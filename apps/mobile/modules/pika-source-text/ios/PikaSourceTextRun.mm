#import "PikaSourceTextRun.h"
#import <React/RCTFabricComponentsPlugins.h>
#import "PikaSourceTextRunComponentDescriptor.h"
#import <react/renderer/components/PikaSourceTextSpec/Props.h>
#import <react/renderer/components/PikaSourceTextSpec/RCTComponentViewHelpers.h>

using namespace facebook::react;

@interface PikaSourceTextRun () <RCTPikaSourceTextRunViewProtocol>

@end

@implementation PikaSourceTextRun {
  NSString *_text;
}

+ (ComponentDescriptorProvider)componentDescriptorProvider {
  return concreteComponentDescriptorProvider<
      PikaSourceTextRunComponentDescriptor>();
}

- (instancetype)initWithFrame:(CGRect)frame {
  if (self = [super initWithFrame:frame]) {
    static const auto defaultProps =
        std::make_shared<const PikaSourceTextRunProps>();
    _props = defaultProps;
  }
  return self;
}

- (void)updateProps:(Props::Shared const &)props
           oldProps:(Props::Shared const &)oldProps {
  const auto &oldViewProps =
      *std::static_pointer_cast<PikaSourceTextRunProps const>(_props);
  const auto &newViewProps =
      *std::static_pointer_cast<PikaSourceTextRunProps const>(props);

  if (newViewProps.text != oldViewProps.text) {
    NSString *text = [NSString stringWithUTF8String:newViewProps.text.c_str()];
    _text = text;
  }

  [super updateProps:props oldProps:oldProps];
}

+ (BOOL)shouldBeRecycled {
  return NO;
}

Class<RCTComponentViewProtocol> PikaSourceTextRunCls(void) {
  return PikaSourceTextRun.class;
}

@end
