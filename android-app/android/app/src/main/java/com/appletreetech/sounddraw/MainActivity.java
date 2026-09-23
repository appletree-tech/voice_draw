package com.appletreetech.sounddraw;

import com.getcapacitor.BridgeActivity;
import android.os.Bundle;
import android.webkit.PermissionRequest;
import com.getcapacitor.BridgeWebChromeClient;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle state) {
        registerPlugin(SaveImagePlugin.class);
        super.onCreate(state);
        bridge.getWebView().setWebChromeClient(new BridgeWebChromeClient(bridge) {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                boolean trusted = "https".equals(request.getOrigin().getScheme())
                    && "localhost".equals(request.getOrigin().getHost())
                    && (request.getOrigin().getPort() == -1 || request.getOrigin().getPort() == 443);
                if (!trusted || request.getResources().length != 1
                    || !PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(request.getResources()[0])) {
                    request.deny(); return;
                }
                super.onPermissionRequest(request);
            }
        });
    }

    @Override
    public void onStop() {
        if (bridge != null) bridge.getWebView().evaluateJavascript("window.SoundDraw?.pause()", null);
        super.onStop();
    }
}
