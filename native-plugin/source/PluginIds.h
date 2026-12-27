#pragma once

#include "pluginterfaces/base/funknown.h"

namespace Steinberg::Vst {
static const FUID FLAIAssistantProcessorUID(0x3A914C21, 0x7B824F50, 0xAB1C28E2, 0x63D90841);
static const FUID FLAIAssistantControllerUID(0x92DA63B8, 0x155344F5, 0xB6728A19, 0x40CE57A3);
}

enum FLAIParameterIds : Steinberg::Vst::ParamID {
    kBridgeTempoId = 100,
    kOpenConsoleId = 101
};
