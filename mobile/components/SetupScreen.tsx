import { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { normalizeServerUrl } from "../lib/server-url";
import { colors } from "../lib/theme";

type SetupScreenProps = {
  /** Pre-filled with the saved/default address when the user is editing it. */
  initialUrl: string;
  onConnect: (url: string) => void;
  /** Present only when there is already a server address to go back to. */
  onCancel?: () => void;
};

/**
 * First-launch (and "change server") screen. Expo Go cannot know which Savora deployment to open,
 * and a phone cannot reach `localhost`, so the user enters a reachable address once; it is kept
 * on the device.
 */
export function SetupScreen({ initialUrl, onConnect, onCancel }: SetupScreenProps) {
  const [value, setValue] = useState(initialUrl);
  const [error, setError] = useState<string | null>(null);

  function handleConnect() {
    const normalized = normalizeServerUrl(value);
    if (!normalized) {
      setError(
        "הכתובת לא תקינה. יש להזין כתובת מלאה, למשל https://savora.example.com או http://192.168.1.20:3010",
      );
      return;
    }
    setError(null);
    onConnect(normalized);
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom", "left", "right"]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.brand}>
            <Text style={styles.title}>Savora</Text>
            <Text style={styles.subtitle}>ספר המתכונים</Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.label}>כתובת האתר</Text>
            <Text style={styles.hint}>
              הזינו את כתובת Savora שאליה הטלפון יכול להתחבר: כתובת HTTPS ציבורית, או כתובת ה-LAN
              של המחשב שמריץ את האתר (למשל http://192.168.1.20:3010) כשהטלפון באותה רשת Wi-Fi.
            </Text>
            <TextInput
              value={value}
              onChangeText={(text) => {
                setValue(text);
                if (error) setError(null);
              }}
              onSubmitEditing={handleConnect}
              placeholder="https://savora.example.com"
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              textContentType="URL"
              returnKeyType="go"
              style={styles.input}
              accessibilityLabel="כתובת האתר של Savora"
            />
            {error ? <Text style={styles.error}>{error}</Text> : null}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="התחברות"
              onPress={handleConnect}
              style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
            >
              <Text style={styles.primaryLabel}>התחברות</Text>
            </Pressable>

            {onCancel ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="ביטול"
                onPress={onCancel}
                style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
              >
                <Text style={styles.secondaryLabel}>ביטול</Text>
              </Pressable>
            ) : null}
          </View>

          <Text style={styles.footnote}>
            הכתובת נשמרת במכשיר. אם השרת לא זמין, אפשר לשנות אותה ממסך השגיאה.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.paper,
  },
  flex: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    justifyContent: "center",
    gap: 20,
    padding: 24,
  },
  brand: {
    alignItems: "center",
    gap: 4,
  },
  title: {
    color: colors.accent,
    fontSize: 34,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  subtitle: {
    color: colors.muted,
    fontSize: 16,
    writingDirection: "rtl",
  },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.line,
    borderRadius: 16,
    borderWidth: 1,
    gap: 12,
    padding: 20,
  },
  label: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: "600",
    textAlign: "right",
    writingDirection: "rtl",
  },
  hint: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 20,
    textAlign: "right",
    writingDirection: "rtl",
  },
  input: {
    backgroundColor: colors.field,
    borderColor: colors.line,
    borderRadius: 10,
    borderWidth: 1,
    color: colors.ink,
    fontSize: 16,
    paddingHorizontal: 12,
    paddingVertical: 12,
    textAlign: "left",
    writingDirection: "ltr",
  },
  error: {
    color: colors.danger,
    fontSize: 13,
    lineHeight: 18,
    textAlign: "right",
    writingDirection: "rtl",
  },
  primaryButton: {
    alignItems: "center",
    backgroundColor: colors.accent,
    borderRadius: 10,
    justifyContent: "center",
    marginTop: 4,
    minHeight: 48,
    paddingHorizontal: 16,
  },
  pressed: {
    opacity: 0.75,
  },
  primaryLabel: {
    color: colors.onAccent,
    fontSize: 16,
    fontWeight: "600",
    writingDirection: "rtl",
  },
  secondaryButton: {
    alignItems: "center",
    borderColor: colors.line,
    borderRadius: 10,
    borderWidth: 1,
    justifyContent: "center",
    minHeight: 44,
    paddingHorizontal: 16,
  },
  secondaryLabel: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: "500",
    writingDirection: "rtl",
  },
  footnote: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
    writingDirection: "rtl",
  },
});
