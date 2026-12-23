#import "warden.h"
// Blood's iPhone host leaves pressable rows out of what VoiceOver reads, so phone.blood sends the
// screen's names itself through this function under its new name.
#define blood_ui_a11y_update warden_show_names
#import "BloodViewController.m"
#undef blood_ui_a11y_update
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>

enum { WENT_AWAY = 1, CAME_BACK = 2, THEME_CHANGED = 3, SWIPED_BACK = 4 };
typedef NS_ENUM(NSUInteger, Typing) { TypingNothing, TypingText, TypingAddress, TypingEmail, TypingDigits, TypingSecret };

/// Blood's view plus what an iPhone app needs around it: a real keyboard, paste, coasting and swiping back.
@interface WardenSurface : BloodSurface <UIKeyInput, UIEditMenuInteractionDelegate>
@end

static __weak WardenSurface *shown;

@implementation WardenSurface {
    Typing _typing;
    CADisplayLink *_coast;
    CGFloat _speed;
    CFTimeInterval _moved;
    UIEditMenuInteraction *_menu;
}

- (instancetype)initWithFrame:(CGRect)frame {
    if (!(self = [super initWithFrame:frame])) return nil;
    shown = self;
    _menu = [[UIEditMenuInteraction alloc] initWithDelegate:self];
    [self addInteraction:_menu];
    UILongPressGestureRecognizer *hold = [[UILongPressGestureRecognizer alloc] initWithTarget:self action:@selector(held:)];
    hold.cancelsTouchesInView = NO;
    [self addGestureRecognizer:hold];
    UIScreenEdgePanGestureRecognizer *edge = [[UIScreenEdgePanGestureRecognizer alloc] initWithTarget:self action:@selector(swiped:)];
    edge.edges = UIRectEdgeLeft;
    [self addGestureRecognizer:edge];
    [self registerForTraitChanges:@[ UITraitUserInterfaceStyle.class ] withHandler:^(WardenSurface *view, UITraitCollection *before) { [view tell:THEME_CHANGED]; }];
    [NSTimer scheduledTimerWithTimeInterval:1 repeats:YES block:^(NSTimer *timer) { [shown refresh]; }];
    return self;
}

- (void)refresh { [self send:Tick mods:0 a:0 b:0 text:nil]; }

- (void)tell:(uint32_t)command {
    if (self.handle) warden_tell(self.handle, command);
    [self refresh];
}

- (BOOL)send:(uint32_t)kind mods:(uint32_t)mods a:(int32_t)a b:(int32_t)b text:(NSData *)text {
    if (![super send:kind mods:mods a:a b:b text:text]) return NO;
    if (!self.finger) [self settleKeyboard];
    return YES;
}

/// Waits for the finger to lift, because the keyboard moves what is under it.
- (void)settleKeyboard {
    Typing next = self.editorBytes;
    if (next == _typing) return;
    _typing = next;
    if (next == TypingNothing) [self resignFirstResponder];
    else if (self.isFirstResponder) [self reloadInputViews];
    else [self becomeFirstResponder];
}

- (BOOL)hasText { return YES; }
- (void)insertText:(NSString *)text {
    if ([text isEqualToString:@"\n"]) [self send:Key mods:0 a:UI_KEY_ENTER b:0 text:nil];
    else [self send:UI_EV_COMMIT mods:0 a:0 b:0 text:[text dataUsingEncoding:NSUTF8StringEncoding]];
}
- (void)deleteBackward { [self send:Key mods:0 a:UI_KEY_BACKSPACE b:0 text:nil]; }
- (UITextAutocorrectionType)autocorrectionType { return UITextAutocorrectionTypeNo; }
- (UITextAutocapitalizationType)autocapitalizationType { return UITextAutocapitalizationTypeNone; }
- (BOOL)isSecureTextEntry { return _typing == TypingSecret; }
- (UIReturnKeyType)returnKeyType { return UIReturnKeyDefault; }
- (UIKeyboardType)keyboardType {
    switch (_typing) {
    case TypingAddress: return UIKeyboardTypeURL;
    case TypingEmail: return UIKeyboardTypeEmailAddress;
    case TypingDigits: return UIKeyboardTypeNumberPad;
    default: return UIKeyboardTypeDefault;
    }
}

- (void)held:(UILongPressGestureRecognizer *)press {
    if (press.state != UIGestureRecognizerStateEnded) return;
    CGPoint at = [press locationInView:self];
    dispatch_async(dispatch_get_main_queue(), ^{
        if (self->_typing != TypingNothing) [self->_menu presentEditMenuWithConfiguration:[UIEditMenuConfiguration configurationWithIdentifier:nil sourcePoint:at]];
    });
}
- (BOOL)canPerformAction:(SEL)action withSender:(id)sender { return action == @selector(paste:) && _typing != TypingNothing && UIPasteboard.generalPasteboard.hasStrings; }
- (void)paste:(id)sender {
    NSString *text = UIPasteboard.generalPasteboard.string;
    if (text) [self insertText:text];
}

- (void)swiped:(UIScreenEdgePanGestureRecognizer *)pan {
    if (pan.state == UIGestureRecognizerStateEnded && [pan translationInView:self].x > 50) [self tell:SWIPED_BACK];
}

- (void)touchesBegan:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event {
    BOOL coasting = _coast != nil;
    [self stopCoasting];
    _speed = 0;
    [super touchesBegan:touches withEvent:event];
    if (!coasting) return;
    self.dragging = YES;
    [self point:UI_EV_BLUR at:self.origin];
}
- (void)touchesMoved:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event {
    CGFloat before = self.previous.y;
    [super touchesMoved:touches withEvent:event];
    CFTimeInterval now = CACurrentMediaTime();
    if (self.dragging && now > _moved) _speed = 0.4 * _speed + 0.6 * (self.previous.y - before) / MAX(now - _moved, 0.004);
    _moved = now;
}
- (void)touchesEnded:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event {
    BOOL dragged = self.dragging;
    [super touchesEnded:touches withEvent:event];
    [self settleKeyboard];
    if (!dragged || fabs(_speed) < 80 || CACurrentMediaTime() - _moved > 0.08) return;
    _coast = [CADisplayLink displayLinkWithTarget:self selector:@selector(coast:)];
    [_coast addToRunLoop:NSRunLoop.mainRunLoop forMode:NSRunLoopCommonModes];
}
- (void)touchesCancelled:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event {
    [super touchesCancelled:touches withEvent:event];
    [self settleKeyboard];
}
- (void)coast:(CADisplayLink *)link {
    [self send:Scroll mods:0 a:0 b:fixed(_speed * link.duration) text:nil];
    _speed *= pow(UIScrollViewDecelerationRateNormal, link.duration * 1000);
    if (fabs(_speed) < 20) [self stopCoasting];
}
- (void)stopCoasting {
    [_coast invalidate];
    _coast = nil;
}
@end

@interface WardenController : UIViewController
@end

@implementation WardenController
- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = UIColor.systemBackgroundColor;
    WardenSurface *surface = [[WardenSurface alloc] initWithFrame:CGRectZero];
    surface.translatesAutoresizingMaskIntoConstraints = NO;
    [self.view addSubview:surface];
    self.view.keyboardLayoutGuide.usesBottomSafeArea = NO;
    [NSLayoutConstraint activateConstraints:@[
        [surface.topAnchor constraintEqualToAnchor:self.view.topAnchor],
        [surface.leadingAnchor constraintEqualToAnchor:self.view.leadingAnchor],
        [surface.trailingAnchor constraintEqualToAnchor:self.view.trailingAnchor],
        [surface.bottomAnchor constraintEqualToAnchor:self.view.keyboardLayoutGuide.topAnchor]
    ]];
}
@end

@interface WardenScene : UIResponder <UIWindowSceneDelegate>
@property(nonatomic) UIWindow *window;
@end

@implementation WardenScene {
    UIView *_cover;
}
- (void)scene:(UIScene *)scene willConnectToSession:(UISceneSession *)session options:(UISceneConnectionOptions *)options {
    self.window = [[UIWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
    self.window.rootViewController = [WardenController new];
    [self.window makeKeyAndVisible];
}
/// Keeps the vault out of the app switcher's picture.
- (void)sceneWillResignActive:(UIScene *)scene {
    _cover = [[UIView alloc] initWithFrame:self.window.bounds];
    _cover.backgroundColor = UIColor.systemBackgroundColor;
    UIImageView *mark = [[UIImageView alloc] initWithImage:[UIImage systemImageNamed:@"lock.shield.fill" withConfiguration:[UIImageSymbolConfiguration configurationWithPointSize:64]]];
    mark.tintColor = [UIColor colorWithRed:0.043 green:0.478 blue:0.42 alpha:1];
    mark.center = _cover.center;
    [_cover addSubview:mark];
    [self.window addSubview:_cover];
}
- (void)sceneDidBecomeActive:(UIScene *)scene {
    UIView *cover = _cover;
    dispatch_async(dispatch_get_main_queue(), ^{ [cover removeFromSuperview]; });
}
- (void)sceneDidEnterBackground:(UIScene *)scene { [shown tell:WENT_AWAY]; }
- (void)sceneWillEnterForeground:(UIScene *)scene { [shown tell:CAME_BACK]; }
@end

@interface WardenApp : UIResponder <UIApplicationDelegate>
@end

@implementation WardenApp
- (UISceneConfiguration *)application:(UIApplication *)app configurationForConnectingSceneSession:(UISceneSession *)session options:(UISceneConnectionOptions *)options {
    UISceneConfiguration *scene = [UISceneConfiguration configurationWithName:nil sessionRole:session.role];
    scene.delegateClass = WardenScene.class;
    return scene;
}
@end

uint64_t blood_ui_a11y_update(uint64_t handle, const UiA11yNode *nodes, uint64_t count, const uint64_t *removed, uint64_t removed_count, const uint8_t *text, uint64_t length, uint64_t focus, uint64_t focus_changed) { return 1; }

float warden_inset_top(void) { return shown.window.safeAreaInsets.top; }
/// The keyboard covers the home indicator.
float warden_inset_bottom(void) { return CGRectGetMaxY(shown.frame) < CGRectGetMaxY(shown.superview.bounds) ? 0 : shown.window.safeAreaInsets.bottom; }

void warden_wake(void) { dispatch_async(dispatch_get_main_queue(), ^{ [shown refresh]; }); }

void warden_start_vault_thread(uint64_t jobs, uint64_t done) {
    NSThread *thread = [[NSThread alloc] initWithBlock:^{
        blood_thread_enter();
        warden_keep_vault(jobs, done);
        blood_thread_leave();
    }];
    thread.stackSize = 8 << 20;
    thread.qualityOfService = NSQualityOfServiceUserInitiated;
    [thread start];
}

bool warden_is_dark(void) { return shown.traitCollection.userInterfaceStyle == UIUserInterfaceStyleDark; }

uint64_t warden_device_name(uint8_t *out, size_t room) { return give_text(UIDevice.currentDevice.name, out, room); }

void warden_copy(const uint8_t *text, size_t length, bool concealed, uint32_t clear_after_seconds) {
    NSMutableDictionary *options = [NSMutableDictionary dictionary];
    if (concealed) options[UIPasteboardOptionLocalOnly] = @YES;
    if (clear_after_seconds > 0) options[UIPasteboardOptionExpirationDate] = [NSDate dateWithTimeIntervalSinceNow:clear_after_seconds];
    [UIPasteboard.generalPasteboard setItems:@[ @{ UTTypeUTF8PlainText.identifier : take_text(text, length) } ] options:options];
}

/// The pasteboard drops what expires by itself.
void warden_clear_copied(void) {}

uint64_t warden_pasteboard(uint8_t *out, size_t room) { return give_text(UIPasteboard.generalPasteboard.string, out, room); }

void warden_open_site(const uint8_t *uri, size_t length) {
    NSURL *url = [NSURL URLWithString:take_text(uri, length)];
    if ([@[ @"https", @"http" ] containsObject:url.scheme.lowercaseString]) [UIApplication.sharedApplication openURL:url options:@{} completionHandler:nil];
}

int main(int argc, char *argv[]) {
    @autoreleasepool { return UIApplicationMain(argc, argv, nil, NSStringFromClass(WardenApp.class)); }
}
