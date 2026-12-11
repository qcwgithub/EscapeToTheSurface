import type { Position3 } from './spatial-geometry';

export interface GuardConfig {
  /** 初始位置，以脚底为准，单位：米。 */
  position: Position3;
  /** 守卫视线距离脚底的高度，单位：米。 */
  eyeHeight: number;
  /** 移动速度，单位：米/秒。 */
  speed: number;
  /** 转向速度，单位：度/秒。 */
  turnSpeed: number;
  /** 发现玩家的最大三维距离，单位：米。 */
  sightDistance: number;
  /** 水平视野的完整角度，范围为大于 0 且不超过 360 度。 */
  sightAngle: number;
  /** 持续看见玩家后开始追逐的时间，单位：秒；0 表示立即追逐。 */
  reactionTime: number;
  /** 失去视线后的搜索时间，单位：秒；0 表示立即返回巡逻。 */
  memoryDuration: number;
  /** 追逐时抓捕玩家的水平距离，单位：米；还需满足视线和高度条件。 */
  catchDistance: number;
  /** 依次循环经过的巡逻点，至少包含一个点。 */
  patrol: Position3[];
}
