import AsyncStorage from "@react-native-async-storage/async-storage";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ForwardRefExoticComponent, RefAttributes } from "react";
import {
  ActivityIndicator,
  BackHandler,
  Linking,
  Platform,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import type { WebViewNavigation, WebViewProps } from "react-native-webview";
import type {
  ShouldStartLoadRequest,
  WebViewErrorEvent,
  WebViewOpenWindowEvent,
} from "react-native-webview/lib/WebViewTypes";

import { ErrorScreen } from "./components/ErrorScreen";
import { SetupScreen } from "./components/SetupScreen";
import { normalizeServerUrl, parseUrl } from "./lib/server-url";
import { colors } from "./lib/theme";

/**
 * Savora for personal iPhone use, running inside Expo Go.
 *
 * The app is a thin native shell around the existing Savora website: Expo Go loads this JS bundle,
 * this app shows the site in a WKWebView. There is no mobile backend and no duplicated product
 * logic. The server address is entered once (or pre-filled from EXPO_PUBLIC_APP_URL) and kept in
 * AsyncStorage.
 */
const SERVER_URL_STORAGE_KEY = "savora.serverUrl.v1";

const DEFAULT_SERVER_URL = normalizeServerUrl(process.env.EXPO_PUBLIC_APP_URL ?? "");

/** `NSURLErrorCancelled`: a navigation was interrupted (e.g. an external link we intercepted). */
const CANCELLED_ERROR_CODE = -999;

/**
 * react-native-webview's published `WebView` class is generic (`P = undefined`), which makes its
 * JSX props resolve to `never` with React 19 types. Re-type the runtime component with the
 * package's own props and ref types.
 */
const SavoraWebView = WebView as unknown as ForwardRefExoticComponent<
  WebViewProps & RefAttributes<WebView>
>;

export default function App() {
  const [hydrated, setHydrated] = useState(false);
  const [serverUrl, setServerUrl] = useState<string | null>(null);
  const [editingServer, setEditingServer] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const webViewRef = useRef<WebView>(null);
  const canGoBackRef = useRef(false);

  // Restore the saved address (or the build-time default) once on launch.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let stored: string | null = null;
      try {
        stored = await AsyncStorage.getItem(SERVER_URL_STORAGE_KEY);
      } catch {
        // Unreadable storage just falls back to the default / setup screen.
      }
      if (cancelled) return;
      setServerUrl(normalizeServerUrl(stored ?? "") ?? DEFAULT_SERVER_URL);
      setHydrated(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleConnect = useCallback(async (url: string) => {
    setServerUrl(url);
    setEditingServer(false);
    setLoadError(null);
    try {
      await AsyncStorage.setItem(SERVER_URL_STORAGE_KEY, url);
    } catch {
      // Losing the saved copy only means the address must be entered again on the next launch.
    }
  }, []);

  const handleCancelEdit = useCallback(() => {
    setEditingServer(false);
  }, []);

  const handleChangeServer = useCallback(() => {
    setLoadError(null);
    setEditingServer(true);
  }, []);

  const handleRetry = useCallback(() => {
    setLoadError(null);
    webViewRef.current?.reload();
  }, []);

  // Keep Savora navigation in the WebView; open everything else in the system browser.
  const handleShouldStartLoad = useCallback(
    (request: ShouldStartLoadRequest): boolean => {
      const { url } = request;
      if (url === "about:blank" || /^(data|blob):/i.test(url)) return true;

      const serverHost = parseUrl(serverUrl ?? "")?.hostname;
      const target = parseUrl(url);
      if (!target) return false;

      if (target.protocol !== "http:" && target.protocol !== "https:") {
        // mailto:, tel:, sms:, ...
        void Linking.openURL(url).catch(() => undefined);
        return false;
      }

      // Same hostname (any scheme/port): this also keeps an http -> https redirect in the app.
      if (serverHost && target.hostname === serverHost) return true;

      void Linking.openURL(url).catch(() => undefined);
      return false;
    },
    [serverUrl],
  );

  // `target="_blank"` links: Savora URLs load in place, external ones go to the system browser.
  const handleOpenWindow = useCallback(
    (event: WebViewOpenWindowEvent) => {
      const url = event.nativeEvent.targetUrl;
      if (!url) return;

      const serverHost = parseUrl(serverUrl ?? "")?.hostname;
      const target = parseUrl(url);
      const isWebUrl = target?.protocol === "http:" || target?.protocol === "https:";
      if (target && isWebUrl && serverHost && target.hostname === serverHost) {
        webViewRef.current?.injectJavaScript(
          `window.location.assign(${JSON.stringify(url)}); true;`,
        );
        return;
      }
      void Linking.openURL(url).catch(() => undefined);
    },
    [serverUrl],
  );

  const handleNavigationStateChange = useCallback((navigation: WebViewNavigation) => {
    canGoBackRef.current = navigation.canGoBack;
  }, []);

  const handleError = useCallback((event: WebViewErrorEvent) => {
    if (event.nativeEvent.code === CANCELLED_ERROR_CODE) return;
    setLoadError(event.nativeEvent.description || "network-error");
  }, []);

  // Android hardware back: leave the setup screen, then walk the WebView history, then exit.
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (editingServer) {
        setEditingServer(false);
        return true;
      }
      if (webViewRef.current && canGoBackRef.current) {
        webViewRef.current.goBack();
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [editingServer]);

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />

      {!hydrated ? (
        <View style={styles.splash}>
          <ActivityIndicator size="large" color={colors.accent} />
        </View>
      ) : !serverUrl || editingServer ? (
        <SetupScreen
          initialUrl={serverUrl ?? ""}
          onConnect={handleConnect}
          onCancel={serverUrl ? handleCancelEdit : undefined}
        />
      ) : (
        <SafeAreaView style={styles.app} edges={["top", "bottom", "left", "right"]}>
          <SavoraWebView
            ref={webViewRef}
            source={{ uri: serverUrl }}
            style={styles.webView}
            containerStyle={styles.webViewContainer}
            originWhitelist={["http://*", "https://*"]}
            javaScriptEnabled
            domStorageEnabled
            cacheEnabled
            sharedCookiesEnabled
            thirdPartyCookiesEnabled
            allowsBackForwardNavigationGestures
            pullToRefreshEnabled
            allowsLinkPreview={false}
            onShouldStartLoadWithRequest={handleShouldStartLoad}
            onOpenWindow={handleOpenWindow}
            onNavigationStateChange={handleNavigationStateChange}
            onError={handleError}
            startInLoadingState
            renderLoading={() => (
              <View style={styles.loading}>
                <ActivityIndicator size="large" color={colors.accent} />
                <Text style={styles.loadingLabel}>טוען את Savora…</Text>
              </View>
            )}
          />
          {loadError ? (
            <ErrorScreen
              description={loadError}
              onRetry={handleRetry}
              onChangeServer={handleChangeServer}
            />
          ) : null}
        </SafeAreaView>
      )}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  splash: {
    alignItems: "center",
    backgroundColor: colors.paper,
    flex: 1,
    justifyContent: "center",
  },
  app: {
    backgroundColor: colors.paper,
    flex: 1,
  },
  webViewContainer: {
    backgroundColor: colors.paper,
    flex: 1,
  },
  webView: {
    backgroundColor: colors.paper,
    flex: 1,
  },
  loading: {
    alignItems: "center",
    bottom: 0,
    left: 0,
    position: "absolute",
    right: 0,
    top: 0,
    backgroundColor: colors.paper,
    gap: 12,
    justifyContent: "center",
  },
  loadingLabel: {
    color: colors.muted,
    fontSize: 14,
    writingDirection: "rtl",
  },
});
