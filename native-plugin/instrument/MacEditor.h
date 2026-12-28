// Compiled as Objective-C++ with ARC. All Cocoa work stays on the main thread.
@interface GarlidoBeatBuddyEditor : NSObject <WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate> {
    Instrument *owner;
    unsigned long seen;
    BOOL ready;
    NSTask *task;
    NSTimer *timer;
    NSFileHandle *reader;
    NSString *origin;
    NSMutableData *startup;
    WKWebView *web;
    NSTextField *status;
}
@property(strong) NSView *container;
- (void)start:(Instrument*)instrument;
- (void)stop;
@end

@implementation GarlidoBeatBuddyEditor
- (void)start:(Instrument*)instrument {
    owner=instrument;
    status=[NSTextField wrappingLabelWithString:@"Beat Buddy • THIS IS IN BETA AND VERY LIKELY BROKEN\nStarting local studio…"];
    status.frame=NSMakeRect(16,16,600,90);
    [self.container addSubview:status];
    NSString *node=nil;
    for(NSString *path in @[@"/opt/homebrew/bin/node",@"/usr/local/bin/node"]) {
        if([[NSFileManager defaultManager] isExecutableFileAtPath:path]) { node=path; break; }
    }
    if(!node) { status.stringValue=@"Install Node.js 22+ at /usr/local/bin/node or /opt/homebrew/bin/node, then reopen Beat Buddy."; return; }
    Dl_info info{};
    if(!dladdr((const void*)&bundleEntry,&info)) {status.stringValue=@"Could not locate Beat Buddy.";return;}
    NSString *contents=[NSString stringWithUTF8String:info.dli_fname].stringByDeletingLastPathComponent.stringByDeletingLastPathComponent;
    NSString *server=[contents stringByAppendingPathComponent:@"Resources/Studio/server.mjs"];
    task=[NSTask new];
    task.executableURL=[NSURL fileURLWithPath:node];
    task.arguments=@[server,@"--instrument",@"--no-browser"];
    NSPipe *pipe=[NSPipe pipe];
    task.standardOutput=pipe;
    task.standardInput=[NSFileHandle fileHandleWithNullDevice];
    NSError *error=nil;
    if(![task launchAndReturnError:&error]) {status.stringValue=error.localizedDescription;return;}
    reader=pipe.fileHandleForReading;
    fcntl(reader.fileDescriptor,F_SETFL,O_NONBLOCK);
    startup=[NSMutableData data];
    timer=[NSTimer scheduledTimerWithTimeInterval:.05 target:self selector:@selector(tick:) userInfo:nil repeats:YES];
}
- (void)tick:(NSTimer*)unused {
    if(!task.running) {
        [timer invalidate];
        [web removeFromSuperview];
        status.stringValue=@"Studio stopped. Check the plug-in resources and Node.js 22+ installation.";
        return;
    }
    if(!web) {
        char bytes[2048];
        ssize_t count=read(reader.fileDescriptor,bytes,sizeof(bytes));
        if(count<=0)return;
        [startup appendBytes:bytes length:count];
        NSString *text=[[NSString alloc] initWithData:startup encoding:NSUTF8StringEncoding];
        if(![text containsString:@"\n"])return;
        NSString *line=[text componentsSeparatedByString:@"\n"].firstObject;
        NSString *prefix=@"Beat Buddy is running at http://127.0.0.1:";
        if(![line hasPrefix:prefix]){status.stringValue=@"Studio did not start.";[timer invalidate];return;}
        NSInteger port=[line substringFromIndex:prefix.length].integerValue;
        if(port<1||port>65535)return;
        origin=[NSString stringWithFormat:@"http://127.0.0.1:%ld/",(long)port];
        WKWebViewConfiguration *config=[WKWebViewConfiguration new];
        config.websiteDataStore=[WKWebsiteDataStore nonPersistentDataStore];
        [config.userContentController addScriptMessageHandler:self name:@"beatBuddy"];
        NSString *bridge=@"window.chrome={webview:{postMessage:s=>window.webkit.messageHandlers.beatBuddy.postMessage(s),addEventListener:(_,fn)=>window.bbReceive=data=>fn({data})}};";
        [config.userContentController addUserScript:[[WKUserScript alloc] initWithSource:bridge injectionTime:WKUserScriptInjectionTimeAtDocumentStart forMainFrameOnly:YES]];
        web=[[WKWebView alloc] initWithFrame:self.container.bounds configuration:config];
        web.autoresizingMask=NSViewWidthSizable|NSViewHeightSizable;
        web.navigationDelegate=self;web.UIDelegate=self;
        [self.container addSubview:web];
        [web loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:[origin stringByAppendingString:@"?instrument=1"]]]];
    }
    if(!ready)return;
    if(seen!=owner->version) {
        seen=owner->version;
        auto split=owner->snapshot.find('\n');
        NSString *json=split==std::string::npos ? @"null" : [NSString stringWithUTF8String:owner->snapshot.c_str()+split+1];
        [self send:[@"restore:" stringByAppendingString:json?:@"null"]];
    }
    [self send:[NSString stringWithFormat:@"host:%d,%d,%d,%d",owner->engine.tempo.load(),owner->engine.running.load(),owner->engine.beat.load(),owner->slot.status]];
}
- (void)send:(NSString*)message {
    [web callAsyncJavaScript:@"window.bbReceive(message)" arguments:@{@"message":message} inFrame:nil inContentWorld:WKContentWorld.pageWorld completionHandler:nil];
}
- (void)userContentController:(WKUserContentController*)controller didReceiveScriptMessage:(WKScriptMessage*)message {
    if(!owner || !origin || !message.frameInfo.mainFrame || ![message.frameInfo.request.URL.absoluteString isEqualToString:[origin stringByAppendingString:@"?instrument=1"]] ||
       ![message.body isKindOfClass:NSString.class])return;
    NSString *s=message.body;
    if([s isEqualToString:@"ready"]) { ready=YES;seen=owner->version-1; }
    else if([s isEqualToString:@"restored"]) self.container.identifier=@"BeatBuddyRestored";
    else if([s isEqualToString:@"guest-load"]) owner->slot.command(1);
    else if([s isEqualToString:@"guest-edit"]) owner->slot.command(2);
    else if([s isEqualToString:@"guest-remove"]) owner->slot.command(3);
    else if([s isEqualToString:@"listen"]) owner->engine.audition=1;
    else if([s isEqualToString:@"stop"]) owner->engine.audition=0;
    else if([s hasPrefix:@"state:"] && s.length<=limit+6) owner->acceptScore([s substringFromIndex:6].UTF8String);
}
- (void)webView:(WKWebView*)view decidePolicyForNavigationAction:(WKNavigationAction*)action decisionHandler:(void (^)(WKNavigationActionPolicy))reply {
    NSString *url=action.request.URL.absoluteString;
    if(action.shouldPerformDownload && [url hasPrefix:[@"blob:" stringByAppendingString:origin]]) reply(WKNavigationActionPolicyDownload);
    else reply([url isEqualToString:[origin stringByAppendingString:@"?instrument=1"]] ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
}
- (void)webView:(WKWebView*)view navigationAction:(WKNavigationAction*)action didBecomeDownload:(WKDownload*)download { download.delegate=self; }
- (void)download:(WKDownload*)download decideDestinationUsingResponse:(NSURLResponse*)response suggestedFilename:(NSString*)file completionHandler:(void (^)(NSURL*))reply {
    NSSavePanel *panel=[NSSavePanel savePanel];panel.nameFieldStringValue=file.lastPathComponent;
    reply([panel runModal]==NSModalResponseOK ? panel.URL : nil);
}
- (void)webView:(WKWebView*)view runOpenPanelWithParameters:(WKOpenPanelParameters*)params initiatedByFrame:(WKFrameInfo*)frame completionHandler:(void (^)(NSArray<NSURL*>*))reply {
    NSOpenPanel *panel=[NSOpenPanel openPanel];panel.allowsMultipleSelection=params.allowsMultipleSelection;
    panel.canChooseDirectories=params.allowsDirectories;
    reply([panel runModal]==NSModalResponseOK ? panel.URLs : nil);
}
- (void)webView:(WKWebView*)view runJavaScriptConfirmPanelWithMessage:(NSString*)message initiatedByFrame:(WKFrameInfo*)frame completionHandler:(void (^)(BOOL))reply {
    NSAlert *alert=[NSAlert new];alert.messageText=message;
    [alert addButtonWithTitle:@"Continue"];[alert addButtonWithTitle:@"Cancel"];
    reply([alert runModal]==NSAlertFirstButtonReturn);
}
- (void)stop {
    if(owner && owner->slot.guest)owner->slot.guest->hide();
    [timer invalidate];timer=nil;
    [web.configuration.userContentController removeScriptMessageHandlerForName:@"beatBuddy"];
    web.navigationDelegate=nil;web.UIDelegate=nil;[web stopLoading];
    [self.container removeFromSuperview];
    if(task.running)[task terminate];
    [reader closeFile];owner=nullptr;
}
@end

class View final: public IPlugView {
    Instrument* owner;
    ViewRect size{0,0,1100,740};
    GarlidoBeatBuddyEditor* editor=nil;
public:
    REFCOUNT
    explicit View(Instrument* instrument):owner(instrument){owner->addRef();}
    ~View(){removed();owner->release();}
    tresult PLUGIN_API queryInterface(const TUID uid,void** out) override {
        if(!out)return kInvalidArgument;
        *out=nullptr;
        if(!same(uid,FUnknown_iid)&&!same(uid,IPlugView_iid))return kNoInterface;
        *out=static_cast<IPlugView*>(this);addRef();return kResultOk;
    }
    tresult PLUGIN_API isPlatformTypeSupported(FIDString type) override {
        return type && !strcmp(type,"NSView")?kResultOk:kResultFalse;
    }
    tresult PLUGIN_API attached(void* parent,FIDString type) override {
        if(!parent||isPlatformTypeSupported(type)!=kResultOk||owner->editorAttached||!NSThread.isMainThread)return kResultFalse;
        owner->editorAttached=true;
        editor=[GarlidoBeatBuddyEditor new];
        editor.container=[[NSView alloc] initWithFrame:NSMakeRect(0,0,size.getWidth(),size.getHeight())];
        [(__bridge NSView*)parent addSubview:editor.container];
        [editor start:owner];
        return kResultOk;
    }
    tresult PLUGIN_API removed() override {
        if(editor){[editor stop];editor=nil;owner->editorAttached=false;}
        return kResultOk;
    }
    tresult PLUGIN_API getSize(ViewRect* r) override {if(!r)return kInvalidArgument;*r=size;return kResultOk;}
    tresult PLUGIN_API onSize(ViewRect* r) override {
        if(!r)return kInvalidArgument;
        size=*r;[editor.container setFrameSize:NSMakeSize(size.getWidth(),size.getHeight())];return kResultOk;
    }
    tresult PLUGIN_API canResize() override{return kResultTrue;}
    tresult PLUGIN_API checkSizeConstraint(ViewRect* r) override {
        if(!r)return kInvalidArgument;
        r->right=r->left+std::clamp<int>(r->getWidth(),640,4096);
        r->bottom=r->top+std::clamp<int>(r->getHeight(),420,2160);
        return kResultOk;
    }
    tresult PLUGIN_API setFrame(IPlugFrame*) override{return kResultOk;}
    tresult PLUGIN_API onFocus(TBool) override{return kResultOk;}
    tresult PLUGIN_API onKeyDown(char16,int16,int16) override{return kResultFalse;}
    tresult PLUGIN_API onKeyUp(char16,int16,int16) override{return kResultFalse;}
    tresult PLUGIN_API onWheel(float) override{return kResultFalse;}
};
