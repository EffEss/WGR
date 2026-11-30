// Private same-origin resources for the WebView2 globe. No listener or external server.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <algorithm>
#include <wininet.h>
#include <compressapi.h>
#include <shlwapi.h>
#include <shlobj.h>
#include <wrl.h>
#include <string>
#include <vector>
#include <memory>
#include <thread>
#include "WebView2.h"
using namespace Microsoft::WRL;
using std::wstring;
struct Asset { const wchar_t* path; int id; const wchar_t* mime; };
struct Feed { const wchar_t* path; const wchar_t* remote; const wchar_t* fallback; };
#include "routes.h"
constexpr wchar_t origin[]=L"https://mrww.local";
constexpr UINT downloaded=WM_APP+1;
static HWND window;
static ComPtr<ICoreWebView2Environment> environment;
static ComPtr<ICoreWebView2Controller> controller;
static ComPtr<ICoreWebView2> view;
static wstring archive;
static void failure(){MessageBoxW(window,L"Could not open the radar globe. Check that Microsoft Edge WebView2 Runtime is installed.",L"Drizzle Worldwide",MB_ICONERROR);PostQuitMessage(1);}
static void resize(){if(controller){RECT r;GetClientRect(window,&r);controller->put_Bounds(r);}}
static ComPtr<IStream> unpack(int id){
    ComPtr<IStream> stream;
    auto res=FindResourceW(nullptr,MAKEINTRESOURCEW(id),RT_RCDATA);
    DWORD count=SizeofResource(nullptr,res);
    auto raw=static_cast<const BYTE*>(LockResource(LoadResource(nullptr,res)));
    if(!raw || count<4)return stream;
    DWORD size;memcpy(&size,raw,4);
    std::vector<BYTE> data(size);
    DECOMPRESSOR_HANDLE decoder{};
    if(CreateDecompressor(COMPRESS_ALGORITHM_LZMS,nullptr,&decoder)){
        SIZE_T actual{};
        if(Decompress(decoder,raw+4,count-4,data.data(),size,&actual)&&actual==size)
            stream.Attach(SHCreateMemStream(data.data(),size));
        CloseDecompressor(decoder);
    }
    return stream;
}
static HRESULT reply(ICoreWebView2WebResourceRequestedEventArgs* args,IStream* body,int code,const wchar_t* mime){
    ComPtr<ICoreWebView2WebResourceResponse> response;
    wstring headers=wstring(L"Cache-Control: no-store\r\nContent-Type: ")+mime;
    HRESULT hr=environment->CreateWebResourceResponse(body,code,code==200?L"OK":L"Unavailable",headers.c_str(),&response);
    return FAILED(hr)?hr:args->put_Response(response.Get());
}
struct Download {
    ComPtr<ICoreWebView2WebResourceRequestedEventArgs> args;
    ComPtr<ICoreWebView2Deferral> deferral;
    wstring url, fallback;
    std::vector<BYTE> data;
    int status=503;
};
static int get(HINTERNET session,const wstring& url,std::vector<BYTE>& data){
    HINTERNET req=InternetOpenUrlW(session,url.c_str(),nullptr,0,INTERNET_FLAG_RELOAD|INTERNET_FLAG_NO_CACHE_WRITE|
        INTERNET_FLAG_NO_COOKIES|INTERNET_FLAG_NO_UI,0);
    if(!req)return 503;
    DWORD code=503,size=sizeof(code);
    HttpQueryInfoW(req,HTTP_QUERY_STATUS_CODE|HTTP_QUERY_FLAG_NUMBER,&code,&size,nullptr);
    if(code==200){
        BYTE buf[16384];DWORD n;
        for(;;){
            if(!InternetReadFile(req,buf,sizeof(buf),&n)||data.size()+n>32000000){code=503;break;}
            if(!n)break;
            data.insert(data.end(),buf,buf+n);
        }
    }
    InternetCloseHandle(req);
    return code;
}
// Only publisher paths constructed from a known product and a numeric UTC stamp.
static wstring regionalUrl(const wstring& path){
    const wstring jma=L"https://www.jma.go.jp/bosai/jmatile/data/nowc/";
    if(path==L"/regional/japan")return jma+L"targetTimes_N1.json";
    if(path.rfind(L"/regional/japan-tile/",0)==0){
        const auto args=path.substr(21);
        const auto sep=args.find(L'/');
        if(sep!=14 || args.find_first_not_of(L"0123456789/")!=wstring::npos)return {};
        const auto stamp=args.substr(0,sep),tile=args.substr(sep+1);
        if(tile.empty() || tile.size()>12 || std::count(tile.begin(),tile.end(),L'/')!=2)return {};
        return jma+stamp+L"/none/"+stamp+L"/surf/hrpns/"+tile+L".png";
    }
    const wstring imd=L"https://dss.imd.gov.in/dwr_img/GIS/marine.php?action=";
    if(path==L"/regional/india")return imd+L"get_radar_mosaic_layers";
    const wstring canada=L"https://geo.weather.gc.ca/geomet?SERVICE=WMS";
    const wstring singapore=L"https://api-open.data.gov.sg/v2/real-time/api/weather-radar-images/480km?date=";
    if(path==L"/regional/canada")return canada+L"&VERSION=1.3.0&REQUEST=GetCapabilities&layer=RADAR_1KM_RRAI";
    if(path.rfind(L"/regional/singapore/",0)==0){
        const auto day=path.substr(20);
        if(day.size()==10 && day.find_first_not_of(L"0123456789-")==wstring::npos)return singapore+day;
        return {};
    }
    auto split=path.find(L'/',10), end=path.rfind(L'/');
    if(split==wstring::npos || split==end)return {};
    auto op=path.substr(10,split-10), region=path.substr(split+1,end-split-1), stamp=path.substr(end+1);
    bool list=op==L"index";
    if((!list && op!=L"frame") || stamp.size()!=(list?10:14) || stamp.find_first_not_of(L"0123456789")!=wstring::npos)return {};
    auto day=stamp.substr(0,8), clock=stamp.substr(8);
    if(region==L"CANADA" && !list)
        return canada+L"&VERSION=1.1.1&REQUEST=GetMap&LAYERS=RADAR_1KM_RRAI&STYLES=&SRS=EPSG:4326"
            L"&BBOX=-141,41,-52,72&WIDTH=4000&HEIGHT=3000&FORMAT=image/png&TRANSPARENT=true&TIME="+
            day.substr(0,4)+L"-"+day.substr(4,2)+L"-"+day.substr(6)+L"T"+clock.substr(0,2)+L":"+clock.substr(2,2)+L":00Z";
    if(region==L"INDIA" && !list)return imd+L"radar_tile&service=WMS&request=GetMap&version=1.1.1&layers=radar:mosaic_cappi_1km_"+
        day+L"_"+clock.substr(0,4)+L"&styles=&srs=EPSG:4326&bbox=66,5,100,38&width=3400&height=3300&format=image/png&transparent=true";
    wstring base,key;
    if(region==L"EUROPE" || region==L"EUROPE2"){
        base=region==L"EUROPE"?L"https://object-store.os-api.cci1.ecmwf.int/openradar-24h-backup":L"https://s3.waw3-1.cloudferro.com/openradar-24h";
        key=day.substr(0,4)+L"/"+day.substr(4,2)+L"/"+day.substr(6,2)+L"/OPERA/COMP/OPERA@"+day+L"T"+clock.substr(0,4);
        if(!list)key+=L"@0@DBZH.tiff";
    }else{
        if(region!=L"CONUS" && region!=L"CARIB" && region!=L"GUAM" && region!=L"ALASKA" && region!=L"HAWAII")return {};
        base=L"https://noaa-mrms-pds.s3.amazonaws.com";
        key=region+L"/MergedReflectivityQCComposite_00.50/"+day+L"/MRMS_MergedReflectivityQCComposite_00.50_"+day+L"-"+clock;
        if(!list)key+=L".grib2.gz";
    }
    return base+(list?L"/?list-type=2&prefix=":L"/")+key;
}
static HRESULT resource(ICoreWebView2*,ICoreWebView2WebResourceRequestedEventArgs* args){
    ComPtr<ICoreWebView2WebResourceRequest> req;
    LPWSTR uri=nullptr;
    if(FAILED(args->get_Request(&req))||FAILED(req->get_Uri(&uri)))return E_FAIL;
    wstring path(uri);CoTaskMemFree(uri);
    if(path.rfind(wstring(origin)+L"/",0)!=0)return S_OK;
    path.erase(0,wcslen(origin));
    const auto query=path.find_first_of(L"?#");
    const auto params=query==wstring::npos ? wstring{} : path.substr(query+1);
    if(query!=wstring::npos)path.resize(query);
    for(const auto& a:assets)if(path==a.path){
        auto stream=unpack(a.id);return reply(args,stream.Get(),stream?200:500,a.mime);
    }
    wstring url,fallback;
    if(path==L"/regional/sg-image" && !params.empty() && params.size()<8192){
        wchar_t decoded[8192];DWORD length=8192;
        constexpr wchar_t source[]=L"https://dgs-backend-app-assets-production.s3.ap-southeast-1.amazonaws.com/nea-rain-radar-images/png/480km/";
        if(SUCCEEDED(UrlUnescapeW(const_cast<wchar_t*>(params.c_str()),decoded,&length,0)) &&
           wstring(decoded).rfind(source,0)==0)url=decoded;
    }else if(path.rfind(L"/regional/",0)==0)url=regionalUrl(path);
    if(path==L"/feed/wind")url=L"https://aviationweather.gov/data/cache/metars.cache.csv.gz";
    else if(path.rfind(L"/feed/",0)==0){
        for(const auto& f:feeds)if(path==f.path){
            const wstring base=L"https://sirocco.accuweather.com/";
            url=base+f.remote;if(*f.fallback)fallback=base+f.fallback;
            break;
        }
    }
    if(!url.empty()){
        auto job=std::make_unique<Download>();
        job->args=args;job->url=url;job->fallback=fallback;
        HRESULT hr=args->GetDeferral(&job->deferral);
        if(FAILED(hr))return hr;
        auto* result=job.release();
        std::thread([result](){
            HINTERNET net=InternetOpenW(L"Drizzle Worldwide",INTERNET_OPEN_TYPE_PRECONFIG,nullptr,nullptr,0);
            if(net){
                DWORD timeout=12000;
                for(auto option:{INTERNET_OPTION_CONNECT_TIMEOUT,INTERNET_OPTION_RECEIVE_TIMEOUT})
                    InternetSetOptionW(net,option,&timeout,sizeof(timeout));
                result->status=get(net,result->url,result->data);
                if(result->status==404&&!result->fallback.empty())result->status=get(net,result->fallback,result->data);
                InternetCloseHandle(net);
            }
            PostMessageW(window,downloaded,0,reinterpret_cast<LPARAM>(result));
        }).detach();
        return S_OK;
    }
    // Optional prepared observation grids alongside the executable.
    const bool grid=path.rfind(L"/observations/",0)==0, india=path.rfind(L"/imagery/",0)==0;
    if(grid||india){
        const auto name=path.substr(path.find(L'/',1)+1);
        if(name.size()>3 && name.substr(name.size()-3)==L".js" &&
           name.substr(0,name.size()-3).find_first_not_of(L"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-")==wstring::npos){
            ComPtr<IStream> stream;
            wstring dir=archive+(grid?L"observations\\":L"imagery\\");
            if(SUCCEEDED(SHCreateStreamOnFileEx((dir+name).c_str(),STGM_READ|STGM_SHARE_DENY_NONE,0,FALSE,nullptr,&stream)))
                return reply(args,stream.Get(),200,L"text/javascript");
            if(name==L"timeline.js"||name==L"europe-timeline.js"||name==L"india-observations.js")
                return reply(args,nullptr,200,L"text/javascript");
        }
    }
    return reply(args,nullptr,404,L"text/plain");
}
static LRESULT CALLBACK proc(HWND hwnd,UINT msg,WPARAM wp,LPARAM lp){
    if(msg==downloaded){
        std::unique_ptr<Download> job(reinterpret_cast<Download*>(lp));
        ComPtr<IStream> body;
        if(job->status==200)body.Attach(SHCreateMemStream(job->data.data(),static_cast<UINT>(job->data.size())));
        reply(job->args.Get(),body.Get(),job->status,L"application/octet-stream");
        job->deferral->Complete();return 0;
    }
    if(msg==WM_SIZE){resize();return 0;}
    if(msg==WM_DESTROY){PostQuitMessage(0);return 0;}
    return DefWindowProcW(hwnd,msg,wp,lp);
}
int WINAPI wWinMain(HINSTANCE module,HINSTANCE,LPWSTR,int show){
    if(FAILED(CoInitializeEx(nullptr,COINIT_APARTMENTTHREADED)))return 1;
    wchar_t path[MAX_PATH];GetModuleFileNameW(nullptr,path,MAX_PATH);PathRemoveFileSpecW(path);
    archive=wstring(path)+L"\\mrww-data\\";
    if(FAILED(SHGetFolderPathW(nullptr,CSIDL_LOCAL_APPDATA,nullptr,0,path)))return 1;
    const wstring profile=wstring(path)+L"\\Drizzle-mrww";
    WNDCLASSW wc{};wc.hInstance=module;wc.lpfnWndProc=proc;wc.lpszClassName=L"DrizzleMrww";
    wc.hIcon=LoadIconW(module,MAKEINTRESOURCEW(101));wc.hCursor=LoadCursorW(nullptr,IDC_ARROW);
    RegisterClassW(&wc);
    window=CreateWindowW(wc.lpszClassName,L"Drizzle Worldwide",WS_OVERLAPPEDWINDOW,CW_USEDEFAULT,CW_USEDEFAULT,1040,780,nullptr,nullptr,module,nullptr);
    if(!window)return 1;
    ShowWindow(window,show);
    auto hr=CreateCoreWebView2EnvironmentWithOptions(nullptr,profile.c_str(),nullptr,
      Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>([](HRESULT hr,ICoreWebView2Environment* env){
        if(FAILED(hr)){failure();return hr;}environment=env;
        return env->CreateCoreWebView2Controller(window,Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>(
          [](HRESULT hr,ICoreWebView2Controller* ctrl)->HRESULT{
            if(FAILED(hr)){failure();return hr;}controller=ctrl;ctrl->get_CoreWebView2(&view);resize();
            view->AddWebResourceRequestedFilter(L"https://mrww.local/*",COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL);
            view->add_WebResourceRequested(Callback<ICoreWebView2WebResourceRequestedEventHandler>(resource).Get(),nullptr);
            return view->Navigate(L"https://mrww.local/globe.html");
          }).Get());
      }).Get());
    if(FAILED(hr))failure();
    MSG msg{};while(GetMessageW(&msg,nullptr,0,0)>0){TranslateMessage(&msg);DispatchMessageW(&msg);}
    if(controller)controller->Close();view.Reset();controller.Reset();environment.Reset();CoUninitialize();return int(msg.wParam);
}
