#pragma once
// WinRT event tokens are signed 64-bit cookies. MinGW omits EventToken.h.
typedef struct EventRegistrationToken { __int64 value; } EventRegistrationToken;
