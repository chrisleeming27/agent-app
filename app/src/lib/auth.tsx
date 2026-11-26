import type { Session } from "@supabase/supabase-js";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

import { supabase } from "./supabase";

export type Agent = {
  id: string;
  display_name: string;
  license_number: string | null;
  agency_name: string | null;
  phone: string | null;
};

type AuthState = {
  loading: boolean;
  session: Session | null;
  agent: Agent | null;
  /** Re-reads the agent's profile row, e.g. after first-time setup. */
  refreshAgent: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthState | null>(null);

async function fetchAgent(userId: string): Promise<Agent | null> {
  const { data, error } = await supabase
    .from("agents")
    .select("id, display_name, license_number, agency_name, phone")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [agent, setAgent] = useState<Agent | null>(null);

  const load = useCallback(async (next: Session | null) => {
    setSession(next);
    try {
      setAgent(next ? await fetchAgent(next.user.id) : null);
    } catch {
      setAgent(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => load(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      // Token refreshes don't change who's signed in; skip the profile re-read.
      if (event === "TOKEN_REFRESHED") setSession(next);
      else load(next);
    });
    return () => sub.subscription.unsubscribe();
  }, [load]);

  const refreshAgent = useCallback(async () => {
    if (session) setAgent(await fetchAgent(session.user.id));
  }, [session]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
  }, []);

  return (
    <AuthContext.Provider value={{ loading, session, agent, refreshAgent, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
