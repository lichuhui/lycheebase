// 工作流图标短名 → lucide 组件（创建表单/列表/节点卡共用；独立文件避免 ReactFlow 进主包）
import { Activity, Clock, Database, GitBranch, Globe, Mail, Repeat, Sparkles } from "lucide-react";

export const WF_ICONS: Record<string, typeof Activity> = {
  activity: Activity,
  clock: Clock,
  db: Database,
  globe: Globe,
  mail: Mail,
  branch: GitBranch,
  repeat: Repeat,
  sparkles: Sparkles,
};

export function wfIcon(name?: string | null) {
  return WF_ICONS[name ?? ""] ?? Activity;
}
