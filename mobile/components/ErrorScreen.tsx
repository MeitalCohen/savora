import { Pressable, StyleSheet, Text, View } from "react-native";

import { colors } from "../lib/theme";

type ErrorScreenProps = {
  description: string;
  onRetry: () => void;
  onChangeServer: () => void;
};

/**
 * Overlay shown when the WebView cannot load the site (server unreachable, wrong address, no
 * network). Rendered on top of the WebView so retrying keeps the navigation history.
 */
export function ErrorScreen({ description, onRetry, onChangeServer }: ErrorScreenProps) {
  return (
    <View style={styles.overlay} accessibilityRole="alert">
      <Text style={styles.title}>לא הצלחנו לטעון את Savora</Text>
      <Text style={styles.body}>
        בדקו שהטלפון מחובר לרשת ושהשרת של Savora זמין. אפשר לנסות שוב או לשנות את כתובת השרת.
      </Text>
      <Text style={styles.detail} numberOfLines={3} selectable>
        {description}
      </Text>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="ניסיון נוסף"
        onPress={onRetry}
        style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
      >
        <Text style={styles.primaryLabel}>ניסיון נוסף</Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="שינוי כתובת השרת"
        onPress={onChangeServer}
        style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
      >
        <Text style={styles.secondaryLabel}>שינוי כתובת השרת</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    backgroundColor: colors.paper,
    bottom: 0,
    left: 0,
    position: "absolute",
    right: 0,
    top: 0,
    gap: 12,
    justifyContent: "center",
    padding: 24,
  },
  title: {
    color: colors.ink,
    fontSize: 20,
    fontWeight: "700",
    textAlign: "center",
    writingDirection: "rtl",
  },
  body: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 22,
    textAlign: "center",
    writingDirection: "rtl",
  },
  detail: {
    color: colors.muted,
    fontSize: 12,
    textAlign: "center",
  },
  primaryButton: {
    alignItems: "center",
    backgroundColor: colors.accent,
    borderRadius: 10,
    justifyContent: "center",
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
});
