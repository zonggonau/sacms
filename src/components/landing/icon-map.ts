import {
  Sparkles, Cpu, Layout, LayoutTemplate, Zap, Webhook, Languages,
  GitBranch, Shield, Globe, Database,
  Brain, CreditCard, PenLine, FileEdit, Code2, Rocket,
  Bot, MessageCircle,
  Landmark, Newspaper, ShoppingBag, Palmtree, Coffee,
  Package, Building2, Lightbulb,
  Server, HardDrive, Layers, ShieldCheck, Activity, Link, Users, PlusCircle, Table, Banknote,
  Palette, GraduationCap, HeartPulse, FolderPlus, Send, BarChart3,
  type LucideIcon,
} from "lucide-react"

export const iconMap: Record<string, LucideIcon> = {
  Sparkles, Cpu, Layout, LayoutTemplate, Zap, Webhook, Languages,
  GitBranch, Shield, Globe, Database,
  Brain, CreditCard, PenLine, FileEdit, Code2, Rocket,
  Bot, MessageCircle,
  Landmark, Newspaper, ShoppingBag, Palmtree, Coffee,
  Package, Building2, Lightbulb,
  Server, HardDrive, Layers, ShieldCheck, Activity, Link, Users, PlusCircle, Table, Banknote,
  Palette, GraduationCap, HeartPulse, FolderPlus, Send, BarChart3,
}

export function getIcon(name: string, fallback: LucideIcon = Sparkles): LucideIcon {
  return iconMap[name] || fallback
}
