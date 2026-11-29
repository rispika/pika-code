#pragma once

#include "PikaSourceTextRunShadowNode.h"

#include <react/renderer/componentregistry/ComponentDescriptorProviderRegistry.h>
#include <react/renderer/core/ConcreteComponentDescriptor.h>

namespace facebook::react {
using PikaSourceTextRunComponentDescriptor =
    ConcreteComponentDescriptor<PikaSourceTextRunShadowNode>;

void PikaSourceTextRunSpec_registerComponentDescriptorsFromCodegen(
    std::shared_ptr<const ComponentDescriptorProviderRegistry> registry);
} // namespace facebook::react
