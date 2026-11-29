#pragma once

#include <react/renderer/components/PikaSourceTextSpec/EventEmitters.h>
#include <react/renderer/components/PikaSourceTextSpec/Props.h>
#include <react/renderer/components/PikaSourceTextSpec/States.h>
#include <react/renderer/components/view/ConcreteViewShadowNode.h>

namespace facebook::react {
extern const char PikaSourceTextRunComponentName[];

using PikaSourceTextRunShadowNode =
    ConcreteViewShadowNode<PikaSourceTextRunComponentName, PikaSourceTextRunProps,
                           PikaSourceTextRunEventEmitter, PikaSourceTextRunState>;
} // namespace facebook::react
