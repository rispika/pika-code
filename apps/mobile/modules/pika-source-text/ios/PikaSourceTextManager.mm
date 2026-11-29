#import <React/RCTUIManager.h>
#import <React/RCTViewManager.h>

@interface PikaSourceTextManager : RCTViewManager
@end

@implementation PikaSourceTextManager

RCT_EXPORT_MODULE(PikaSourceText)

- (UIView *)view {
  return [[UIView alloc] init];
}

@end

@interface PikaSourceTextRunManager : RCTViewManager
@end

@implementation PikaSourceTextRunManager

RCT_EXPORT_MODULE(PikaSourceTextRun)

- (UIView *)view {
  return nil;
}

@end
