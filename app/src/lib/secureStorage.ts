import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

// Supabase session storage backed by the iOS Keychain / Android Keystore,
// per the spec's Security section ("Sessions are stored in the device's
// secure keychain").
//
// SecureStore values can be size-limited on some devices, and a Supabase
// session can run past 2 KB, so long values are split across numbered keys.

const CHUNK = 1800;

const countKey = (key: string) => `${key}.n`;
const chunkKey = (key: string, i: number) => `${key}.${i}`;

async function removeChunks(key: string) {
  const n = Number((await SecureStore.getItemAsync(countKey(key))) ?? 0);
  await Promise.all(
    Array.from({ length: n }, (_, i) => SecureStore.deleteItemAsync(chunkKey(key, i)))
  );
  await SecureStore.deleteItemAsync(countKey(key));
}

const native = {
  async getItem(key: string): Promise<string | null> {
    const raw = await SecureStore.getItemAsync(countKey(key));
    if (raw === null) return null;
    const n = Number(raw);
    const parts = await Promise.all(
      Array.from({ length: n }, (_, i) => SecureStore.getItemAsync(chunkKey(key, i)))
    );
    if (parts.some((p) => p === null)) return null;
    return parts.join("");
  },
  async setItem(key: string, value: string): Promise<void> {
    await removeChunks(key);
    const parts = value.match(new RegExp(`[\\s\\S]{1,${CHUNK}}`, "g")) ?? [""];
    await Promise.all(parts.map((p, i) => SecureStore.setItemAsync(chunkKey(key, i), p)));
    await SecureStore.setItemAsync(countKey(key), String(parts.length));
  },
  async removeItem(key: string): Promise<void> {
    await removeChunks(key);
  },
};

// Expo web has no keychain. Web is only used for quick previews of the agent
// app; vendors and buyers use the separate Next.js site.
const web = {
  async getItem(key: string) {
    return typeof localStorage === "undefined" ? null : localStorage.getItem(key);
  },
  async setItem(key: string, value: string) {
    if (typeof localStorage !== "undefined") localStorage.setItem(key, value);
  },
  async removeItem(key: string) {
    if (typeof localStorage !== "undefined") localStorage.removeItem(key);
  },
};

export const secureStorage = Platform.OS === "web" ? web : native;
