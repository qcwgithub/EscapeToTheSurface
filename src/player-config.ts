export interface PlayerConfig {
  /** 碰撞圆柱半径，单位：米。守卫目前使用相同的碰撞尺寸。 */
  radius: number;
  /** 碰撞圆柱高度，单位：米。 */
  height: number;
  /** 一次移动允许跨越的最大高度差，单位：米。 */
  maxStep: number;
  /** 移动速度，单位：米/秒。 */
  speed: number;
  /** 玩家视线距离脚底的高度，单位：米。 */
  eyeHeight: number;
  /** 旧矿道原型使用的贴图名称；立体地图不使用。 */
  texture?: string;
}
