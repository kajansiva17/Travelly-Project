package lk.travelly.app;

import android.content.Intent;
import android.os.Bundle;
import android.provider.Settings;
import android.view.KeyEvent;
import android.webkit.JavascriptInterface;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;
import com.google.android.gms.common.api.ResolvableApiException;
import com.google.android.gms.location.LocationRequest;
import com.google.android.gms.location.LocationServices;
import com.google.android.gms.location.LocationSettingsRequest;

public class MainActivity extends BridgeActivity {

    private static final int REQUEST_LOCATION_SETTINGS = 7101;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().addJavascriptInterface(new TravellyNative(), "TravellyNative");
        }
    }

    // Lets the web app ask Android to switch the phone's location (GPS) on: the same "Turn on device location? OK" box
    // that Google Maps shows. The web app is told with the window events "travellyLocationOn" / "travellyLocationOff".
    private class TravellyNative {
        @JavascriptInterface
        public void enableLocation() {
            runOnUiThread(() -> askToTurnOnLocation());
        }
    }

    private void tellWeb(String event) {
        if (getBridge() != null) getBridge().triggerWindowJSEvent(event);
    }

    private void askToTurnOnLocation() {
        LocationRequest request = new LocationRequest.Builder(com.google.android.gms.location.Priority.PRIORITY_HIGH_ACCURACY, 10000).build();
        LocationSettingsRequest settings = new LocationSettingsRequest.Builder().addLocationRequest(request).setAlwaysShow(true).build();
        LocationServices.getSettingsClient(this).checkLocationSettings(settings)
            .addOnSuccessListener(this, result -> tellWeb("travellyLocationOn"))
            .addOnFailureListener(this, error -> {
                if (error instanceof ResolvableApiException) {
                    try {
                        ((ResolvableApiException) error).startResolutionForResult(this, REQUEST_LOCATION_SETTINGS);
                        return;
                    } catch (Exception ignored) { }
                }
                try { startActivity(new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS)); } catch (Exception ignored) { }
                tellWeb("travellyLocationOff");
            });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQUEST_LOCATION_SETTINGS) {
            tellWeb(resultCode == RESULT_OK ? "travellyLocationOn" : "travellyLocationOff");
        }
    }

    // The phone's own volume still changes as usual; the web app is only told that volume-up was pressed
    // so the Reels player can turn its sound on.
    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_VOLUME_UP && getBridge() != null) {
            getBridge().triggerWindowJSEvent("travellyVolumeUp");
        }
        return super.onKeyDown(keyCode, event);
    }
}
