#include "Shared.h"
#include <ole2.h>
#include <shlobj.h>
#include <shobjidl.h>
#include <WebView2.h>
#include <atomic>
#include <vector>
#include <functional>
#include <memory>

static HWND window;
static Shared* shared;
static LONG seen=0;
static ICoreWebView2Controller* controller;
static ICoreWebView2* web;
static std::wstring url, errorMessage=L"Starting Beat Buddy...";
static bool ready=false;
static std::string pending;
static HANDLE node;
static HANDLE pipeRead;
static std::string stdoutText;
static int ticks=0;
static std::wstring wide(const std::string& value) {
    int count=MultiByteToWideChar(CP_UTF8,0,value.data(),int(value.size()),nullptr,0);
    std::wstring out(count,0);
    MultiByteToWideChar(CP_UTF8,0,value.data(),int(value.size()),out.data(),count);
    return out;
}
static std::string utf8(const wchar_t* value) {
    int count=WideCharToMultiByte(CP_UTF8,0,value,-1,nullptr,0,nullptr,nullptr);
    std::string out(count,0);
    WideCharToMultiByte(CP_UTF8,0,value,-1,out.data(),count,nullptr,nullptr);
    if(!out.empty())out.pop_back();
    return out;
}
static void status(std::wstring text) {
    errorMessage=std::move(text);InvalidateRect(window,nullptr,TRUE);
}
template<class Interface,class A,class B>
class Callback final: public Interface {
    std::atomic<ULONG> refs{1};
    IID type{};
    std::function<void(A,B)> fn;
public:
    Callback(const wchar_t* iid,std::function<void(A,B)> f):fn(std::move(f)){IIDFromString(iid,&type);}
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id,void** out) override {
        *out=nullptr;
        if(id!=IID_IUnknown && id!=type)return E_NOINTERFACE;
        *out=static_cast<Interface*>(this);AddRef();return S_OK;
    }
    ULONG STDMETHODCALLTYPE AddRef() override {return ++refs;}
    ULONG STDMETHODCALLTYPE Release() override {auto n=--refs;if(!n)delete this;return n;}
    HRESULT STDMETHODCALLTYPE Invoke(A a,B b) override {fn(a,b);return S_OK;}
};
class DropSource final:public IDropSource {
    ULONG refs=1;
public:
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID id,void** out) override {
        *out=nullptr;if(id!=IID_IUnknown && id!=IID_IDropSource)return E_NOINTERFACE;
        *out=this;AddRef();return S_OK;
    }
    ULONG STDMETHODCALLTYPE AddRef() override{return ++refs;}
    ULONG STDMETHODCALLTYPE Release() override{return --refs;}
    HRESULT STDMETHODCALLTYPE QueryContinueDrag(BOOL cancel,DWORD keys) override {
        return cancel ? DRAGDROP_S_CANCEL : keys&MK_LBUTTON ? S_OK : DRAGDROP_S_DROP;
    }
    HRESULT STDMETHODCALLTYPE GiveFeedback(DWORD) override{return DRAGDROP_S_USEDEFAULTCURSORS;}
};
static std::wstring midiPath;
static void prepareMidi(const std::string& data) {
    if(data.size()>2000000 || data.size()%2 || data.rfind("4d546864",0)!=0)return;
    std::vector<unsigned char> bytes;
    const std::string hex="0123456789abcdef";
    for(size_t i=0;i<data.size();i+=2) {
        auto a=hex.find(data[i]),b=hex.find(data[i+1]);
        if(a>15||b>15)return;
        bytes.push_back((a<<4)|b);
    }
    wchar_t temp[MAX_PATH]{}, key[48]{};
    GUID guid{};
    if(!GetTempPathW(MAX_PATH,temp)||FAILED(CoCreateGuid(&guid)))return;
    StringFromGUID2(guid,key,48);
    midiPath=std::wstring(temp)+L"BeatBuddy-"+key+L".mid";
    auto file=CreateFileW(midiPath.c_str(),GENERIC_WRITE,0,nullptr,CREATE_NEW,FILE_ATTRIBUTE_NORMAL,nullptr);
    if(file==INVALID_HANDLE_VALUE){midiPath.clear();return;}
    DWORD written=0;
    WriteFile(file,bytes.data(),DWORD(bytes.size()),&written,nullptr);
    CloseHandle(file);
    if(written==bytes.size())PostMessageW(window,WM_APP+1,0,0);
}
static void dragMidi() {
    // OLE runs a nested message loop, so start it outside WebView's callback.
    IShellItem* item=nullptr;
    IDataObject* data=nullptr;
    DWORD effect=0;
    if(SUCCEEDED(SHCreateItemFromParsingName(midiPath.c_str(),nullptr,IID_IShellItem,(void**)&item))) {
        if(SUCCEEDED(item->BindToHandler(nullptr,BHID_DataObject,IID_IDataObject,(void**)&data))) {
            DropSource source;
            DoDragDrop(data,&source,DROPEFFECT_COPY,&effect);
            data->Release();
        }
        item->Release();
    }
    if(!effect)DeleteFileW(midiPath.c_str());
    midiPath.clear();
    web->PostWebMessageAsString(effect?L"dropped":L"cancelled");
}
static void receive(ICoreWebView2*,ICoreWebView2WebMessageReceivedEventArgs* args) {
    LPWSTR origin=nullptr,text=nullptr;
    if(FAILED(args->get_Source(&origin)))return;
    bool valid=origin && url==origin;
    CoTaskMemFree(origin);
    if(!valid || FAILED(args->TryGetWebMessageAsString(&text)) || !text)return;
    auto message=utf8(text);CoTaskMemFree(text);
    if(message=="ready") {ready=true;seen=0;SetWindowTextW(window,L"Beat Buddy ready");}
    else if(message=="listen"||message=="stop") InterlockedExchange(&shared->audition,message=="listen"?1:-1);
    else if(message=="guest-load"||message=="guest-edit"||message=="guest-remove")
        InterlockedExchange(&shared->guestCommand,message=="guest-load"?1:message=="guest-edit"?2:3);
    else if(message=="restored") SetWindowTextW(window,L"Beat Buddy restored");
    else if(message.rfind("state:",0)==0 && message.size()<=limit+6) {
        pending=message.substr(6);
        if(shared->put(pending,seen))pending.clear();
    } else if(message.rfind("midi:",0)==0 && midiPath.empty())prepareMidi(message.substr(5));
}
static void resized() {
    if(controller){RECT rect;GetClientRect(window,&rect);controller->put_Bounds(rect);}
}
static void loaded(HRESULT hr,ICoreWebView2Controller* value) {
    if(FAILED(hr)||!value){status(L"WebView2 could not attach to this window.");return;}
    controller=value;controller->AddRef();
    if(FAILED(controller->get_CoreWebView2(&web)))return;
    ICoreWebView2Settings* settings=nullptr;
    if(SUCCEEDED(web->get_Settings(&settings))) {
        settings->put_AreDevToolsEnabled(FALSE);settings->put_AreDefaultContextMenusEnabled(FALSE);
        settings->put_AreHostObjectsAllowed(FALSE);
        settings->put_IsStatusBarEnabled(FALSE);settings->Release();
    }
    EventRegistrationToken token{};
    auto nav=new Callback<ICoreWebView2NavigationStartingEventHandler,ICoreWebView2*,ICoreWebView2NavigationStartingEventArgs*>(
        L"{9adbe429-f36d-432b-9ddc-f8881fbd76e3}",[](auto*,auto* args){
            LPWSTR uri=nullptr;args->get_Uri(&uri);
            if(!uri||url!=uri)args->put_Cancel(TRUE);
            CoTaskMemFree(uri);
        });
    web->add_NavigationStarting(nav,&token);nav->Release();
    auto popup=new Callback<ICoreWebView2NewWindowRequestedEventHandler,ICoreWebView2*,ICoreWebView2NewWindowRequestedEventArgs*>(
        L"{d4c185fe-c81c-4989-97af-2d3fa7ab5651}",[](auto*,auto* args){args->put_Handled(TRUE);});
    web->add_NewWindowRequested(popup,&token);popup->Release();
    auto messages=new Callback<ICoreWebView2WebMessageReceivedEventHandler,ICoreWebView2*,ICoreWebView2WebMessageReceivedEventArgs*>(
        L"{57213f19-00e6-49fa-8e07-898ea01ecbd2}",receive);
    web->add_WebMessageReceived(messages,&token);messages->Release();
    resized();controller->put_IsVisible(TRUE);web->Navigate(url.c_str());
}
static void environment(HRESULT hr,ICoreWebView2Environment* value) {
    if(FAILED(hr)||!value){status(L"Install Microsoft Edge WebView2 Runtime and reopen Beat Buddy.");return;}
    auto callback=new Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler,HRESULT,ICoreWebView2Controller*>(
        L"{6c4819f3-c9b7-4260-8127-c9f5bde7f68c}",loaded);
    hr=value->CreateCoreWebView2Controller(window,callback);callback->Release();
    if(FAILED(hr))status(L"Cannot create the embedded editor.");
}
static void openWeb() {
    auto dll=LoadLibraryExW((moduleDir(nullptr)+L"WebView2Loader.dll").c_str(),nullptr,LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR|LOAD_LIBRARY_SEARCH_SYSTEM32);
    auto create=dll?(decltype(&CreateCoreWebView2EnvironmentWithOptions))GetProcAddress(dll,"CreateCoreWebView2EnvironmentWithOptions"):nullptr;
    if(!create){status(L"Missing WebView2Loader.dll. Reinstall the entire bundle.");return;}
    wchar_t local[MAX_PATH]{};
    if(FAILED(SHGetFolderPathW(nullptr,CSIDL_LOCAL_APPDATA,nullptr,0,local)))return;
    auto folder=std::wstring(local)+L"\\BeatBuddy\\WebView2";
    auto callback=new Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler,HRESULT,ICoreWebView2Environment*>(
        L"{4e8a3389-c9d8-4bd2-b6b5-124fee6cc14d}",environment);
    auto hr=create(nullptr,folder.c_str(),nullptr,callback);callback->Release();
    if(FAILED(hr))status(L"Install Microsoft Edge WebView2 Runtime and reopen the editor.");
}

static void startServer() {
    wchar_t pf[MAX_PATH]{};
    SHGetFolderPathW(nullptr,CSIDL_PROGRAM_FILES,nullptr,0,pf);
    auto exe=std::wstring(pf)+L"\\nodejs\\node.exe";
    auto dir=moduleDir(nullptr)+L"..\\Resources\\Studio";
    auto command=L"\""+exe+L"\" \""+dir+L"\\server.mjs\" --no-browser --instrument";
    SECURITY_ATTRIBUTES security{sizeof(SECURITY_ATTRIBUTES),nullptr,TRUE};
    HANDLE write=nullptr;
    if(!CreatePipe(&pipeRead,&write,&security,0))return;
    SetHandleInformation(pipeRead,HANDLE_FLAG_INHERIT,0);
    STARTUPINFOW startup{};startup.cb=sizeof(startup);
    startup.dwFlags=STARTF_USESTDHANDLES;
    startup.hStdOutput=write;startup.hStdError=write;
    startup.hStdInput=CreateFileW(L"NUL",GENERIC_READ,FILE_SHARE_READ|FILE_SHARE_WRITE,&security,OPEN_EXISTING,0,nullptr);
    PROCESS_INFORMATION process{};
    if(CreateProcessW(exe.c_str(),command.data(),nullptr,nullptr,TRUE,CREATE_NO_WINDOW,nullptr,dir.c_str(),&startup,&process)) {
        node=process.hProcess;
        CloseHandle(process.hThread);
    } else status(L"Install Node.js 22+ in Program Files\\nodejs and reinstall the full Beat Buddy bundle.");
    CloseHandle(startup.hStdInput);CloseHandle(write);
}
static void poll() {
    if(!node) return;
    if(!IsWindow(GetParent(window))){PostQuitMessage(0);return;}
    if(node && url.empty()) {
        DWORD available=0,n=0;
        char buf[512];
        if(PeekNamedPipe(pipeRead,nullptr,0,nullptr,&available,nullptr)&&available &&
            ReadFile(pipeRead,buf,std::min<DWORD>(sizeof(buf),available),&n,nullptr))stdoutText.append(buf,n);
        auto start=stdoutText.find("http://127.0.0.1:");
        if(start!=std::string::npos) {
            auto end=stdoutText.find('/',start+17);
            if(end!=std::string::npos) {
                url=wide(stdoutText.substr(start,end-start+1))+L"?instrument=1";
                openWeb();
            }
        }
        if(++ticks>400 || WaitForSingleObject(node,0)==WAIT_OBJECT_0) {
            status(L"Local studio failed to start. Check Node.js 22+ and the plug-in resources.");
            KillTimer(window,1);
        }
    }
    if(!ready || !web)return;
    if(!pending.empty() && shared->put(pending,seen))pending.clear();
    std::string state;
    if(shared->read(state,seen)) {
        auto sep=state.find('\n');
        std::wstring json=sep==std::string::npos ? L"null" : wide(state.substr(sep+1));
        web->PostWebMessageAsString((L"restore:"+json).c_str());
    }
    const auto host=L"host:"+std::to_wstring(shared->tempo100)+L","+std::to_wstring(shared->running)+L","+std::to_wstring(shared->beat100)+L","+std::to_wstring(shared->guestStatus);
    static std::wstring previous;
    if(host!=previous){web->PostWebMessageAsString(host.c_str());previous=host;}
}
static LRESULT CALLBACK windowProc(HWND h,UINT msg,WPARAM w,LPARAM l) {
    switch(msg) {
        case WM_TIMER:poll();return 0;
        case WM_APP+1:dragMidi();return 0;
        case WM_SIZE:resized();return 0;
        case WM_SETFOCUS:if(controller)controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);return 0;
        case WM_PAINT:{
            PAINTSTRUCT ps;
            auto dc=BeginPaint(h,&ps);
            SetTextColor(dc,RGB(227,240,255));SetBkMode(dc,TRANSPARENT);
            TextOutW(dc,20,20,errorMessage.c_str(),int(errorMessage.size()));
            EndPaint(h,&ps);return 0;
        }
        case WM_DESTROY:PostQuitMessage(0);return 0;
    }
    return DefWindowProcW(h,msg,w,l);
}
int WINAPI wWinMain(HINSTANCE instance,HINSTANCE,LPWSTR,int) {
    if(__argc!=3 || FAILED(OleInitialize(nullptr)))return 1;
    HWND parent=(HWND)(uintptr_t)_wcstoui64(__wargv[1],nullptr,10);
    auto mapping=OpenFileMappingW(FILE_MAP_ALL_ACCESS,FALSE,__wargv[2]);
    if(!mapping||!IsWindow(parent))return 2;
    shared=(Shared*)MapViewOfFile(mapping,FILE_MAP_ALL_ACCESS,0,0,sizeof(Shared));
    if(!shared)return 3;
    WNDCLASSW cls{};cls.hInstance=instance;cls.lpfnWndProc=windowProc;cls.lpszClassName=L"BeatBuddy09Studio";
    cls.hbrBackground=(HBRUSH)GetStockObject(BLACK_BRUSH);
    RegisterClassW(&cls);
    RECT r{};GetClientRect(parent,&r);
    window=CreateWindowExW(0,cls.lpszClassName,L"Beat Buddy Studio",WS_CHILD|WS_VISIBLE|WS_CLIPCHILDREN,
        0,0,r.right,r.bottom,parent,nullptr,instance,nullptr);
    if(!window)return 4;
    startServer();
    SetTimer(window,1,50,nullptr);
    MSG msg{};
    while(GetMessageW(&msg,nullptr,0,0)>0){TranslateMessage(&msg);DispatchMessageW(&msg);}
    if(controller){controller->Close();controller->Release();}
    if(web)web->Release();
    if(node){TerminateProcess(node,0);CloseHandle(node);}
    if(pipeRead)CloseHandle(pipeRead);
    UnmapViewOfFile(shared);CloseHandle(mapping);OleUninitialize();
    return 0;
}
