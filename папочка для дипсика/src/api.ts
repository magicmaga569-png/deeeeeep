import type { GroupOption, ScheduleResponse } from "./types";

const API_BASE = import.meta.env.VITE_API_BASE ?? "";

async function request<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, { signal });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const message =
      body && typeof body === "object" && "error" in body
        ? String((body as { error: unknown }).error)
        : `Ошибка ${res.status}`;
    throw new Error(message);
  }
  return body as T;
}

export async function fetchGroups(signal?: AbortSignal): Promise<GroupOption[]> {
  const data = await request<{ groups: GroupOption[] }>("/api/groups", signal);
  return data.groups;
}

export async function fetchSchedule(groupId: number, signal?: AbortSignal): Promise<ScheduleResponse> {
  return request<ScheduleResponse>(`/api/schedule?group=${encodeURIComponent(groupId)}`, signal);
}
