#include "PluginController.h"
#include "PluginIds.h"
#include "PluginProcessor.h"
#include "PluginVersion.h"

#include "public.sdk/source/main/pluginfactory.h"

using namespace Steinberg;
using namespace Steinberg::Vst;

BEGIN_FACTORY_DEF("Beat Buddy", "", "")

DEF_CLASS2(
    INLINE_UID_FROM_FUID(FLAIAssistantProcessorUID),
    PClassInfo::kManyInstances,
    kVstAudioEffectClass,
    "FL//AI Producer Companion",
    Vst::kDistributable,
    "Fx",
    FULL_VERSION_STR,
    kVstVersionString,
    FLAIAssistantProcessor::createInstance)

DEF_CLASS2(
    INLINE_UID_FROM_FUID(FLAIAssistantControllerUID),
    PClassInfo::kManyInstances,
    kVstComponentControllerClass,
    "FL//AI Producer Companion Controller",
    0,
    "",
    FULL_VERSION_STR,
    kVstVersionString,
    FLAIAssistantController::createInstance)

END_FACTORY
