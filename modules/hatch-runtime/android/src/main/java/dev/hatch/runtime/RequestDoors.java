package dev.hatch.runtime;

import android.net.Uri;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReadableArray;
import com.facebook.react.bridge.ReadableMap;
import com.facebook.react.bridge.ReadableType;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.modules.network.NetworkingModule;
import expo.modules.kotlin.services.AppGuard;
import java.io.IOException;
import kotlin.Pair;
import okhttp3.RequestBody;

/** The files a request reads (ReactDoors.kt). In Java because React Native keeps these two interfaces from Kotlin. */
final class RequestDoors {
  private static final String REFUSED = "This app may not use this file";

  /** On a new module, so these are first in both lists: whoever else reads files for a request (blobs) comes after. */
  static void on(NetworkingModule module, ReactApplicationContext context) {
    module.addUriHandler$ReactAndroid(new Reading(context));
    module.addRequestBodyHandler$ReactAndroid(new Sending(context));
  }

  /** An address that is no web address and that the app may not read. */
  private static final class Reading implements NetworkingModule.UriHandler {
    private final ReactApplicationContext context;

    Reading(ReactApplicationContext context) {
      this.context = context;
    }

    @Override
    public boolean supports(Uri uri, String responseType) {
      String scheme = uri.getScheme();
      return !"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme) && AppGuard.refuses(context, uri.toString());
    }

    @Override
    public Pair<WritableMap, byte[]> fetch(Uri uri) throws IOException {
      throw new IOException(REFUSED);
    }
  }

  /** An upload of a file the app may not read, alone or as one part of a form. */
  private static final class Sending implements NetworkingModule.RequestBodyHandler {
    private final ReactApplicationContext context;

    Sending(ReactApplicationContext context) {
      this.context = context;
    }

    private boolean refused(ReadableMap map) {
      return map != null && map.hasKey("uri") && map.getType("uri") == ReadableType.String && AppGuard.refuses(context, map.getString("uri"));
    }

    @Override
    public boolean supports(ReadableMap map) {
      if (refused(map)) return true;
      ReadableArray parts = map.hasKey("formData") && map.getType("formData") == ReadableType.Array ? map.getArray("formData") : null;
      for (int i = 0; parts != null && i < parts.size(); i++) {
        if (parts.getType(i) == ReadableType.Map && refused(parts.getMap(i))) return true;
      }
      return false;
    }

    @Override
    public RequestBody toRequestBody(ReadableMap map, String contentType) {
      throw new IllegalArgumentException(REFUSED);
    }
  }

  private RequestDoors() {}
}
