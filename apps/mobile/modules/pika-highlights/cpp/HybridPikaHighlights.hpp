#pragma once

#include "HybridPikaHighlightsSpec.hpp"

namespace margelo::nitro::pikahighlights {

class HybridPikaHighlights : public HybridPikaHighlightsSpec {
public:
  HybridPikaHighlights() : HybridObject(TAG) {}

  std::optional<std::shared_ptr<ArrayBuffer>> tokenize(SourceText source,
                                                       double language) override;
};

} // namespace margelo::nitro::pikahighlights
