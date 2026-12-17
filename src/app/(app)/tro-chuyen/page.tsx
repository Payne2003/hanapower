import type { Metadata } from "next";
import { requireContext, can } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { EmptyState } from "@/components/ui/alert";
import { MessagesSquare } from "lucide-react";
import { getPublicEnv } from "@/lib/env";
import { ChatWorkspace } from "./chat-workspace";

export const metadata: Metadata = { title: "Trò chuyện" };
export const dynamic = "force-dynamic";

export default async function ChatPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const ctx = await requireContext();
  if (!can(ctx, "chat.use")) {
    return <EmptyState icon={<MessagesSquare />} title="Bạn chưa được cấp quyền Trò chuyện" description="Liên hệ quản trị viên để được cấp quyền." />;
  }
  const sp = await searchParams;
  const supabase = await createSupabaseServerClient();
  const [{ data: list }, { data: people }, { data: profileAvatars }] = await Promise.all([
    supabase.rpc("chat_list"),
    supabase.rpc("chat_directory"),
    supabase.from("profiles").select("id, avatar_updated_at"),
  ]);
  const avatars = Object.fromEntries(
    ((profileAvatars ?? []) as { id: string; avatar_updated_at: string | null }[]).map((p) => [p.id, p.avatar_updated_at]),
  );
  return (
    <ChatWorkspace
      me={{ id: ctx.user_id, name: ctx.full_name }}
      initialList={(list ?? []) as never}
      people={(people ?? []) as never}
      avatars={avatars}
      canCreateChannel={can(ctx, "chat.create_channel")}
      canAnnounce={can(ctx, "chat.announce")}
      canAdmin={can(ctx, "chat.admin")}
      rtEnv={getPublicEnv()}
      initialConv={sp.c ?? null}
    />
  );
}
