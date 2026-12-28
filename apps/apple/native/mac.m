#import "warden.h"
#import <AppKit/AppKit.h>
#import <UserNotifications/UserNotifications.h>

enum { THEME_CHANGED = 1001, BECAME_ACTIVE = 1002, REOPENED = 1003, NOTICE_OPENED = 1004 };

static NSMutableArray<NSNumber *> *commands;
static uint32_t standing;
static NSStatusItem *status_item;
static NSMenuItem *icon_switch;
static NSInteger copied_at = -1;

void warden_wake(void) {
    dispatch_async(dispatch_get_main_queue(), ^{
        NSEvent *wake = [NSEvent otherEventWithType:NSEventTypeApplicationDefined location:NSZeroPoint modifierFlags:0 timestamp:0 windowNumber:0 context:nil subtype:0 data1:0 data2:0];
        [NSApp postEvent:wake atStart:NO];
    });
}

static void tell(uint32_t command) {
    [commands addObject:@(command)];
    warden_wake();
}

uint32_t warden_next_command(void) {
    if (commands.count == 0) return 0;
    uint32_t command = commands[0].unsignedIntValue;
    [commands removeObjectAtIndex:0];
    return command;
}

void warden_clear_copied(void) {
    if (copied_at >= 0 && NSPasteboard.generalPasteboard.changeCount == copied_at) [NSPasteboard.generalPasteboard clearContents];
    copied_at = -1;
}

void warden_copy(const uint8_t *text, size_t length, bool concealed, uint32_t clear_after_seconds) {
    NSPasteboard *board = NSPasteboard.generalPasteboard;
    [board clearContents];
    [board setString:take_text(text, length) forType:NSPasteboardTypeString];
    // Clipboard managers leave out what carries this type: https://nspasteboard.org
    if (concealed) [board setString:@"" forType:@"org.nspasteboard.ConcealedType"];
    copied_at = clear_after_seconds > 0 ? board.changeCount : -1;
    if (clear_after_seconds == 0) return;
    NSInteger mine = copied_at;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)clear_after_seconds * NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        if (copied_at == mine) warden_clear_copied();
    });
}

static NSString *const HIDES_ICON = @"HidesMenuBarIcon";

static void show_icon(void) {
    BOOL hides = [NSUserDefaults.standardUserDefaults boolForKey:HIDES_ICON];
    status_item.visible = !hides;
    icon_switch.state = hides ? NSControlStateValueOff : NSControlStateValueOn;
}

void warden_switch_menu_bar_icon(void) {
    NSUserDefaults *kept = NSUserDefaults.standardUserDefaults;
    [kept setBool:![kept boolForKey:HIDES_ICON] forKey:HIDES_ICON];
    show_icon();
}

@interface WardenDelegate : NSObject <NSApplicationDelegate, UNUserNotificationCenterDelegate>
@end

@implementation WardenDelegate
- (NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication *)app {
    warden_clear_copied();
    return NSTerminateNow;
}
- (BOOL)applicationShouldHandleReopen:(NSApplication *)app hasVisibleWindows:(BOOL)visible {
    tell(REOPENED);
    return NO;
}
- (void)applicationDidBecomeActive:(NSNotification *)note { tell(BECAME_ACTIVE); }
- (void)userNotificationCenter:(UNUserNotificationCenter *)center didReceiveNotificationResponse:(UNNotificationResponse *)response withCompletionHandler:(void (^)(void))done {
    dispatch_async(dispatch_get_main_queue(), ^{ tell(NOTICE_OPENED); });
    done();
}
- (void)userNotificationCenter:(UNUserNotificationCenter *)center willPresentNotification:(UNNotification *)notification withCompletionHandler:(void (^)(UNNotificationPresentationOptions))show {
    show(UNNotificationPresentationOptionBanner | UNNotificationPresentationOptionList);
}
- (void)choose:(NSMenuItem *)item { tell((uint32_t)item.tag); }
- (void)switchIcon:(NSMenuItem *)item { warden_switch_menu_bar_icon(); }
- (BOOL)validateMenuItem:(NSMenuItem *)item { return standing >= [item.representedObject unsignedIntValue]; }
- (void)observeValueForKeyPath:(NSString *)path ofObject:(id)object change:(NSDictionary *)change context:(void *)context { tell(THEME_CHANGED); }
@end

static WardenDelegate *delegate;

static void take_over_app(void) {
    commands = [NSMutableArray array];
    delegate = [WardenDelegate new];
    NSApp.delegate = delegate;
    UNUserNotificationCenter.currentNotificationCenter.delegate = delegate;
    [NSApp addObserver:delegate forKeyPath:@"effectiveAppearance" options:0 context:NULL];
    status_item = [NSStatusBar.systemStatusBar statusItemWithLength:NSVariableStatusItemLength];
    status_item.button.image = [NSImage imageWithSystemSymbolName:@"lock.shield.fill" accessibilityDescription:@"Warden"];
    status_item.menu = [NSMenu new];
    NSMenu *app_menu = NSApp.mainMenu.itemArray[0].submenu;
    [app_menu insertItemWithTitle:@"About Warden" action:@selector(orderFrontStandardAboutPanel:) keyEquivalent:@"" atIndex:0];
    [app_menu insertItem:NSMenuItem.separatorItem atIndex:1];
    icon_switch = [app_menu insertItemWithTitle:@"Show in Menu Bar" action:@selector(switchIcon:) keyEquivalent:@"" atIndex:2];
    icon_switch.target = delegate;
    [app_menu insertItem:NSMenuItem.separatorItem atIndex:3];
    show_icon();
}

static NSMenu *menu_named(NSString *title) {
    if (title.length == 0) return status_item.menu;
    NSArray<NSMenuItem *> *tops = NSApp.mainMenu.itemArray;
    for (NSMenuItem *top in tops) if ([top.submenu.title isEqualToString:title]) return top.submenu;
    NSMenuItem *top = [NSMenuItem new];
    top.submenu = [[NSMenu alloc] initWithTitle:title];
    [NSApp.mainMenu insertItem:top atIndex:[title isEqualToString:@"File"] ? 1 : (NSInteger)tops.count - 2];
    return top.submenu;
}

/// An item whose title is already in the menu is taken over where it stands.
void warden_add_menu_item(const uint8_t *menu_name, size_t menu_length, const uint8_t *title, size_t title_length, uint32_t key, uint32_t mods, uint32_t needs, uint32_t command) {
    if (!delegate) take_over_app();
    NSMenu *menu = menu_named(take_text(menu_name, menu_length));
    NSString *name = take_text(title, title_length);
    NSInteger hide = [menu indexOfItemWithTarget:nil andAction:@selector(hide:)];
    NSInteger at = hide >= 0 ? hide : menu.numberOfItems;
    if (name.length == 0) {
        [menu insertItem:NSMenuItem.separatorItem atIndex:at];
        return;
    }
    NSMenuItem *item = [menu itemWithTitle:name];
    if (!item) item = [menu insertItemWithTitle:name action:NULL keyEquivalent:@"" atIndex:at];
    item.target = delegate;
    item.action = @selector(choose:);
    item.tag = command;
    item.representedObject = @(needs);
    NSString *letter = key ? [NSString stringWithFormat:@"%C", (unichar)key] : @"";
    item.keyEquivalent = mods & 1 ? letter.uppercaseString : letter;
    item.keyEquivalentModifierMask = NSEventModifierFlagCommand | (mods & 1 ? NSEventModifierFlagShift : 0) | (mods & 2 ? NSEventModifierFlagOption : 0);
}

void warden_check_menu_item(uint32_t command, bool is_on) {
    for (NSMenuItem *top in NSApp.mainMenu.itemArray)
        for (NSMenuItem *item in top.submenu.itemArray)
            if (item.target == delegate && item.action == @selector(choose:) && item.tag == (NSInteger)command) item.state = is_on ? NSControlStateValueOn : NSControlStateValueOff;
}

/// The file in LaunchAgents passes this word.
bool warden_is_opened_at_login(void) { return [NSProcessInfo.processInfo.arguments containsObject:@"--at-login"]; }

void warden_set_waiting(uint32_t count) {
    status_item.button.title = count ? [NSString stringWithFormat:@" %u", count] : @"";
    status_item.button.imagePosition = count ? NSImageLeading : NSImageOnly;
    status_item.button.accessibilityLabel = count ? [NSString stringWithFormat:@"Warden, %u waiting for you", count] : @"Warden";
}

/// The first notice asks for the permission to show notices.
void warden_notify(const uint8_t *id, size_t id_length, const uint8_t *title, size_t title_length, const uint8_t *text, size_t text_length) {
    UNMutableNotificationContent *content = [UNMutableNotificationContent new];
    content.title = take_text(title, title_length);
    content.body = take_text(text, text_length);
    UNNotificationRequest *request = [UNNotificationRequest requestWithIdentifier:take_text(id, id_length) content:content trigger:nil];
    UNUserNotificationCenter *center = UNUserNotificationCenter.currentNotificationCenter;
    [center requestAuthorizationWithOptions:UNAuthorizationOptionAlert completionHandler:^(BOOL granted, NSError *error) {
        if (granted) [center addNotificationRequest:request withCompletionHandler:nil];
    }];
}

void warden_withdraw(const uint8_t *id, size_t length) {
    NSArray<NSString *> *ids = @[ take_text(id, length) ];
    [UNUserNotificationCenter.currentNotificationCenter removeDeliveredNotificationsWithIdentifiers:ids];
    [UNUserNotificationCenter.currentNotificationCenter removePendingNotificationRequestsWithIdentifiers:ids];
}

void warden_set_menus(uint32_t now) { standing = now; }

static NSWindow *window_named(NSString *title) {
    for (NSWindow *window in NSApp.windows) if ([window.title isEqualToString:title]) return window;
    return nil;
}

void warden_keep_frame(const uint8_t *title, size_t length) {
    NSWindow *window = window_named(take_text(title, length));
    [window setFrameUsingName:@"Main"];
    [window setFrameAutosaveName:@"Main"];
}

static NSString *const SIDEBAR_WIDTH = @"SidebarWidth";

float warden_sidebar_width(void) { return [NSUserDefaults.standardUserDefaults floatForKey:SIDEBAR_WIDTH]; }

void warden_keep_sidebar_width(float width) { [NSUserDefaults.standardUserDefaults setFloat:width forKey:SIDEBAR_WIDTH]; }

bool warden_is_visible(const uint8_t *title, size_t length) { return window_named(take_text(title, length)).isVisible; }

void warden_quit(void) { exit(0); }

bool warden_is_dark(void) {
    [NSApplication sharedApplication];
    return [[NSApp.effectiveAppearance bestMatchFromAppearancesWithNames:@[ NSAppearanceNameAqua, NSAppearanceNameDarkAqua ]] isEqualToString:NSAppearanceNameDarkAqua];
}

uint64_t warden_device_name(uint8_t *out, size_t room) { return give_text(NSHost.currentHost.localizedName, out, room); }

uint64_t warden_pasteboard(uint8_t *out, size_t room) { return give_text([NSPasteboard.generalPasteboard stringForType:NSPasteboardTypeString], out, room); }

void warden_open_site(const uint8_t *uri, size_t length) {
    NSURL *url = [NSURL URLWithString:take_text(uri, length)];
    if ([@[ @"https", @"http" ] containsObject:url.scheme.lowercaseString]) [NSWorkspace.sharedWorkspace openURL:url];
}
