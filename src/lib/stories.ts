import { queryOptions } from "@tanstack/react-query";
import { notFound } from "@tanstack/react-router";

import { supabase } from "@/integrations/supabase/client";

// Every query here runs as the signed-in user, so the database only returns their own rows.
export const storiesQuery = queryOptions({
  queryKey: ["stories"],
  queryFn: async () => {
    const { data, error } = await supabase
      .from("stories")
      .select("id, title, genre, description, created_at")
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return data;
  },
});

export const storyQuery = (id: string) =>
  queryOptions({
    queryKey: ["stories", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("stories").select("*").eq("id", id).maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) throw notFound();
      return data;
    },
  });

export const profileQuery = queryOptions({
  queryKey: ["profile"],
  queryFn: async () => {
    const { data: auth } = await supabase.auth.getUser();
    const user = auth.user;
    if (!user) return { name: "", email: "" };
    const { data } = await supabase
      .from("profiles")
      .select("full_name, email")
      .eq("id", user.id)
      .maybeSingle();
    const meta = user.user_metadata["full_name"];
    const name = data?.full_name || (typeof meta === "string" ? meta : "") || "";
    return { name, email: data?.email || user.email || "" };
  },
});

export function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
