#pragma once
#include <windows.h>
#include <string>

// Create both levels before WebView2 starts so a file named Cache doesn't
// trigger a runtime dialog. Classic's profile is in the parent Cache folder.
static std::wstring portableProfile(){
    std::wstring path(MAX_PATH,L'\0');
    for(;;){
        const DWORD n=GetModuleFileNameW(nullptr,path.data(),static_cast<DWORD>(path.size()));
        if(!n)return {};
        if(n<path.size()){path.resize(n);break;}
        path.resize(path.size()*2);
    }
    const auto slash=path.find_last_of(L"\\/");
    if(slash==std::wstring::npos)return {};
    path.resize(slash);
    for(const auto folder:{L"\\Cache",L"\\Drizzle"}){
        path+=folder;
        if(CreateDirectoryW(path.c_str(),nullptr))continue;
        const auto attrs=GetFileAttributesW(path.c_str());
        if(attrs==INVALID_FILE_ATTRIBUTES || !(attrs&FILE_ATTRIBUTE_DIRECTORY))return {};
    }
    return path;
}
