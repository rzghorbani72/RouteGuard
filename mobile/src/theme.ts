import { StyleSheet } from "react-native";

export const colors = {
  ink: "#122b2a",
  muted: "#526964",
  green: "#137c67",
  background: "#f4f7f4",
  surface: "#ffffff",
  line: "#dce6e0",
  danger: "#a52828",
};

export const shared = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: {
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
    padding: 20,
    paddingBottom: 32,
    gap: 16,
  },
  panel: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 16,
    gap: 14,
  },
  title: { color: colors.ink, fontSize: 28, fontWeight: "800" },
  heading: { color: colors.ink, fontSize: 18, fontWeight: "700" },
  label: { color: colors.ink, fontSize: 14, fontWeight: "600" },
  body: { color: colors.ink, fontSize: 15, lineHeight: 21 },
  hint: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  error: { color: colors.danger, fontSize: 14, lineHeight: 20 },
  input: {
    minHeight: 48,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.ink,
    fontSize: 16,
    backgroundColor: colors.background,
  },
  button: {
    minHeight: 50,
    paddingHorizontal: 16,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.green,
    borderRadius: 12,
  },
  buttonText: { color: "#fff", fontSize: 16, fontWeight: "700" },
  pressed: { opacity: 0.75 },
});
