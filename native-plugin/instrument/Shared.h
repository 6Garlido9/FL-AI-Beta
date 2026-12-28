#pragma once
#include <windows.h>
#include <string>
#include <cstring>

constexpr size_t limit = 8 * 1024 * 1024;
// Only the two UI threads exchange snapshots. Audio never accesses this mapping.
struct Shared {
    volatile LONG busy, version, tempo100, beat100, running, audition;
    volatile LONG guestCommand, guestStatus;
    DWORD length;
    char data[limit];
    bool put(const std::string& value, LONG& seen) {
        if (value.size() > limit || InterlockedCompareExchange(&busy,1,0)) return false;
        length = static_cast<DWORD>(value.size());
        memcpy(data, value.data(), length);
        seen = InterlockedIncrement(&version);
        InterlockedExchange(&busy,0);
        return true;
    }
    bool read(std::string& value, LONG& seen) {
        if (version == seen || InterlockedCompareExchange(&busy,1,0)) return false;
        if (length <= limit) value.assign(data,length);
        seen = version;
        InterlockedExchange(&busy,0);
        return true;
    }
};
inline std::wstring moduleDir(HMODULE module) {
    wchar_t file[32768]{};
    GetModuleFileNameW(module, file, 32768);
    std::wstring path(file);
    return path.substr(0,path.find_last_of(L"\\")+1);
}
