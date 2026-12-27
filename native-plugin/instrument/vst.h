#pragma once
#include "pluginterfaces/base/ibstream.h"
#include "pluginterfaces/base/ipluginbase.h"
#include "pluginterfaces/gui/iplugview.h"
#include "pluginterfaces/vst/ivstaudioprocessor.h"
#include "pluginterfaces/vst/ivsteditcontroller.h"
#include "pluginterfaces/vst/ivstevents.h"
#include "pluginterfaces/vst/ivstprocesscontext.h"
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstring>
#include <string>
#include <vector>
#ifndef __APPLE__
#include <windows.h>
#endif
using namespace Steinberg;
using namespace Steinberg::Vst;
static constexpr TUID instrumentId = INLINE_UID(0xB64AB1E3,0xCE4C4666,0x9B1D7CA1,0x917F0A09);
inline bool same(const char* x, const char* y) { return x && !memcmp(x,y,16); }
