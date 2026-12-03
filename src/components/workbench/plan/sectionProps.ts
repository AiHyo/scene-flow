import type { ProjectData } from '@/types/types';

/** 方案模块各可折叠区块共用的 props（展开状态随项目持久化，见 PlanModule.secOpen / toggleSec） */
export type PlanSectionProps = {
  data: ProjectData;
  /** 更新 data（触发工作台统一自动保存） */
  patch: (partial: Partial<ProjectData>) => void;
  secOpen: (k: string) => boolean;
  toggleSec: (k: string, next: boolean) => void;
  /** 新内容红点提示 */
  fresh?: boolean;
};
