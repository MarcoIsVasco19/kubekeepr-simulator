import { createFileRoute } from "@tanstack/react-router";
import { Lobby } from "@/components/exam/Lobby";

export const Route = createFileRoute("/")({ component: Lobby });
