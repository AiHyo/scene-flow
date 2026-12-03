import type { ProjectData, SceneState } from '@/types/types';

/** 场景模块各可折叠区块共用的 props（展开状态随项目持久化，见 SceneModule.secOpen / toggleSec） */
export type SceneSectionProps = {
  data: ProjectData;
  scene: SceneState;
  secOpen: (k: string) => boolean;
  toggleSec: (k: string, next: boolean) => void;
  /** 新内容红点提示 */
  fresh?: boolean;
};
