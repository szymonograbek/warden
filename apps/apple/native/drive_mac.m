// Debug builds only: plays input into the app's own windows, so a test needs neither the screen nor the keyboard.
#import <AppKit/AppKit.h>
#import <Carbon/Carbon.h>
#import <UserNotifications/UserNotifications.h>
#import <dlfcn.h>
#import <objc/runtime.h>
#ifdef DEBUG

static NSWindow *front(void) {
    for (NSWindow *window in NSApp.windows) if ([window isKindOfClass:NSPanel.class] && window.isVisible && [window.title hasPrefix:@"Warden"]) return window;
    for (NSWindow *window in NSApp.windows) if ([window.title isEqualToString:@"Warden"]) return window;
    return nil;
}

static void press(NSString *characters, uint16_t code, NSEventModifierFlags mods) {
    for (NSNumber *type in @[ @(NSEventTypeKeyDown), @(NSEventTypeKeyUp) ])
        [NSApp postEvent:[NSEvent keyEventWithType:type.unsignedIntegerValue location:NSZeroPoint modifierFlags:mods timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:front().windowNumber context:nil characters:characters charactersIgnoringModifiers:characters isARepeat:NO keyCode:code] atStart:NO];
}

static void mouse(NSArray<NSNumber *> *types, CGFloat x, CGFloat y) {
    NSWindow *window = front();
    NSPoint at = NSMakePoint(x, window.contentView.bounds.size.height - y);
    for (NSNumber *type in types)
        [NSApp postEvent:[NSEvent mouseEventWithType:type.unsignedIntegerValue location:at modifierFlags:0 timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:window.windowNumber context:nil eventNumber:0 clickCount:1 pressure:1] atStart:NO];
}

static void shoot(NSWindow *window, NSString *path) {
    CGImageRef (*capture)(CGRect, uint32_t, uint32_t, uint32_t) = dlsym(RTLD_DEFAULT, "CGWindowListCreateImage");
    CGImageRef image = capture ? capture(CGRectNull, 1 << 3, (uint32_t)window.windowNumber, 1 << 0) : NULL;
    if (!image) { NSLog(@"no capture"); return; }
    [[[[NSBitmapImageRep alloc] initWithCGImage:image] representationUsingType:NSBitmapImageFileTypePNG properties:@{}] writeToFile:path atomically:YES];
    CGImageRelease(image);
}

/// The menu bar item can be off the screen, so it draws itself.
static void shoot_menu_bar_item(NSString *path) {
    for (NSWindow *window in NSApp.windows) {
        if (![window.className isEqualToString:@"NSStatusBarWindow"]) continue;
        NSView *view = window.contentView;
        NSBitmapImageRep *picture = [view bitmapImageRepForCachingDisplayInRect:view.bounds];
        [view cacheDisplayInRect:view.bounds toBitmapImageRep:picture];
        [[picture representationUsingType:NSBitmapImageFileTypePNG properties:@{}] writeToFile:path atomically:YES];
    }
}

static void press_hotkey(void) {
    EventRef event = NULL;
    EventHotKeyID key = { .signature = 0x426C5549, .id = 1 };
    CreateEvent(NULL, kEventClassKeyboard, kEventHotKeyPressed, GetCurrentEventTime(), kEventAttributeNone, &event);
    SetEventParameter(event, kEventParamDirectObject, typeEventHotKeyID, sizeof(key), &key);
    NSLog(@"hotkey status=%d", (int)SendEventToEventTarget(event, GetApplicationEventTarget()));
    ReleaseEvent(event);
}

static void choose(NSString *title) {
    NSMutableArray<NSMenu *> *menus = [NSMutableArray array];
    for (NSMenuItem *top in NSApp.mainMenu.itemArray) if (top.submenu) [menus addObject:top.submenu];
    for (NSMenu *menu in menus) {
        [menu update];
        NSMenuItem *item = [menu itemWithTitle:title];
        if (!item) continue;
        NSLog(@"menu %@ enabled=%d", title, item.enabled);
        if (item.enabled) [NSApp sendAction:item.action to:item.target from:item];
        return;
    }
}

static void report_icon(void) {
    for (NSWindow *window in NSApp.windows)
        if ([window.className isEqualToString:@"NSStatusBarWindow"]) NSLog(@"icon shown=%d frame=%@", [[window valueForKey:@"statusItem"] isVisible], NSStringFromRect(window.frame));
    NSLog(@"dock badge='%@' switch=%ld", NSApp.dockTile.badgeLabel, [NSApp.mainMenu.itemArray[0].submenu itemWithTitle:@"Show in Menu Bar"].state);
}

static void choose_in_icon(NSString *title) {
    for (NSWindow *window in NSApp.windows) {
        if (![window.className isEqualToString:@"NSStatusBarWindow"]) continue;
        NSMenu *menu = [[window valueForKey:@"statusItem"] menu];
        NSLog(@"icon menu: %@", [[menu.itemArray valueForKey:@"title"] componentsJoinedByString:@" | "]);
        NSMenuItem *item = [menu itemWithTitle:title];
        [NSApp sendAction:item.action to:item.target from:item];
    }
}

static void obey(NSString *line) {
    NSRange space = [line rangeOfString:@" "];
    NSString *verb = space.location == NSNotFound ? line : [line substringToIndex:space.location];
    NSString *rest = space.location == NSNotFound ? @"" : [line substringFromIndex:space.location + 1];
    NSArray<NSString *> *parts = [rest componentsSeparatedByString:@" "];
    NSArray<NSNumber *> *moves = @{
        @"click" : @[ @(NSEventTypeMouseMoved), @(NSEventTypeLeftMouseDown), @(NSEventTypeLeftMouseUp) ],
        @"move" : @[ @(NSEventTypeMouseMoved) ],
        @"press" : @[ @(NSEventTypeMouseMoved), @(NSEventTypeLeftMouseDown) ],
        @"drag" : @[ @(NSEventTypeLeftMouseDragged) ],
        @"release" : @[ @(NSEventTypeLeftMouseUp) ],
    }[verb];
    if (moves) mouse(moves, parts[0].doubleValue, parts[1].doubleValue);
    if ([verb isEqualToString:@"cursor"]) {
        NSView *view = [front().contentView hitTest:NSMakePoint(300, 300)];
        NSData *(^shown)(void) = ^{ return NSCursor.currentCursor.image.TIFFRepresentation; };
        [NSCursor.resizeLeftRightCursor set];
        NSData *resize = shown();
        [NSCursor.arrowCursor set];
        NSLog(@"control differs=%d", ![resize isEqual:shown()]);
        [view cursorUpdate:[NSEvent enterExitEventWithType:NSEventTypeCursorUpdate location:NSZeroPoint modifierFlags:0 timestamp:0 windowNumber:front().windowNumber context:nil eventNumber:0 trackingNumber:0 userData:NULL]];
        NSLog(@"cursor resizes=%d", [resize isEqual:shown()]);
    }
    if ([verb isEqualToString:@"key"]) {
        NSDictionary<NSString *, NSArray *> *named = @{ @"enter" : @[ @"\r", @36 ], @"escape" : @[ @"\x1b", @53 ], @"tab" : @[ @"\t", @48 ], @"down" : @[ @"\uF701", @125 ], @"up" : @[ @"\uF700", @126 ], @"c" : @[ @"c", @8 ], @"e" : @[ @"e", @14 ], @"f" : @[ @"f", @3 ], @"l" : @[ @"l", @37 ], @"o" : @[ @"o", @31 ], @"s" : @[ @"s", @1 ] };
        NSEventModifierFlags mods = 0;
        if ([parts containsObject:@"cmd"]) mods |= NSEventModifierFlagCommand;
        if ([parts containsObject:@"shift"]) mods |= NSEventModifierFlagShift;
        if ([parts containsObject:@"opt"]) mods |= NSEventModifierFlagOption;
        NSArray *known = named[parts[0]];
        NSString *typed = known ? known[0] : parts[0];
        press(mods & NSEventModifierFlagShift ? typed.uppercaseString : typed, known ? [known[1] unsignedShortValue] : 0, mods);
    }
    if ([verb isEqualToString:@"menu"]) choose(rest);
    if ([verb isEqualToString:@"iconmenu"]) choose_in_icon(rest);
    if ([verb isEqualToString:@"icon"]) report_icon();
    if ([verb isEqualToString:@"hotkey"]) press_hotkey();
    if ([verb isEqualToString:@"board"]) NSLog(@"pasteboard types=%@ length=%lu", NSPasteboard.generalPasteboard.types, [NSPasteboard.generalPasteboard stringForType:NSPasteboardTypeString].length);
    if ([verb isEqualToString:@"shot"]) shoot(front(), rest);
    if ([verb isEqualToString:@"badge"]) shoot_menu_bar_item(rest);
    if ([verb isEqualToString:@"size"]) { front().styleMask &= ~NSWindowStyleMaskResizable; [front() setContentSize:NSMakeSize(parts[0].doubleValue, parts[1].doubleValue)]; }
    if ([verb isEqualToString:@"theme"]) NSApp.appearance = [NSAppearance appearanceNamed:[rest isEqualToString:@"dark"] ? NSAppearanceNameDarkAqua : NSAppearanceNameAqua];
    if ([verb isEqualToString:@"close"]) [front() performClose:nil];
    if ([verb isEqualToString:@"reopen"]) [NSApp.delegate applicationShouldHandleReopen:NSApp hasVisibleWindows:NO];
}

/// WARDEN_DRIVE names a file of lines. A `wait` line pauses for that many milliseconds.
__attribute__((constructor)) static void drive(void) {
    const char *path = getenv("WARDEN_DRIVE");
    if (!path) return;
    // A test must not leave a question from the system on the person's screen.
    IMP refuse = imp_implementationWithBlock(^(id center, UNAuthorizationOptions options, void (^answer)(BOOL, NSError *)) {
        NSLog(@"asked to show notices");
        answer(NO, nil);
    });
    class_replaceMethod(UNUserNotificationCenter.class, @selector(requestAuthorizationWithOptions:completionHandler:), refuse, "v@:Q@?");
    NSString *script = [NSString stringWithContentsOfFile:@(path) encoding:NSUTF8StringEncoding error:nil];
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_DEFAULT, 0), ^{
        for (NSString *line in [script componentsSeparatedByString:@"\n"]) {
            if ([line hasPrefix:@"wait "]) usleep((useconds_t)[line substringFromIndex:5].intValue * 1000);
            else if ([line hasPrefix:@"type "]) {
                for (NSUInteger i = 5; i < line.length; i++) {
                    dispatch_sync(dispatch_get_main_queue(), ^{ press([line substringWithRange:NSMakeRange(i, 1)], 0, 0); });
                    usleep(25000);
                }
            } else if (line.length) dispatch_sync(dispatch_get_main_queue(), ^{ obey(line); });
        }
    });
}
#endif
