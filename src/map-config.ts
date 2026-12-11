import type { GuardConfig } from './guard-config';
import type { MovementSettings, PointXZ, Position3 } from './spatial-geometry';

export interface SolidDefinition {
  /** 地图内唯一的物体 ID，供其他配置引用。 */
  id: string;
  /** 外观分类，对应 visual.colors 中的键。 */
  kind: string;
  /** 物体顶面是否可以站立。 */
  walkable: boolean;
  /** 盒体的最小坐标；与 max 配对，不与 footprint 同时使用。 */
  min?: Position3;
  /** 盒体的最大坐标；与 min 配对。 */
  max?: Position3;
  /** 多边形物体的底部高度，单位：米。 */
  minY?: number;
  /** 多边形物体的顶部高度，单位：米。 */
  maxY?: number;
  /** 凸多边形底面顶点，按顺时针或逆时针排列。 */
  footprint?: PointXZ[];
  /** 盒体内的斜坡高度；多边形底面不支持斜坡。 */
  ramp?: {
    /** 盒体最小 X 处的表面高度，单位：米。 */
    heightAtMinX: number;
    /** 盒体最大 X 处的表面高度，单位：米。 */
    heightAtMaxX: number;
  };
}

export interface DemoArea {
  /** 地图内唯一的区域 ID。 */
  id: string;
  /** 区域 X 轴下界，单位：米。 */
  minX: number;
  /** 区域 X 轴上界，单位：米。 */
  maxX: number;
  /** 区域 Z 轴下界，单位：米。 */
  minZ: number;
  /** 区域 Z 轴上界，单位：米。 */
  maxZ: number;
  /** 判断角色进入区域时的高度上界，单位：米。 */
  maxY: number;
}

export interface DemoExit {
  /** 撤离点名称。 */
  label: string;
  /** 撤离点位置，单位：米。 */
  position: Position3;
  /** 默认的水平触发半径，单位：米；设置 approachArea 时不使用。 */
  radius: number;
  /** 可选的水平矩形触发范围；position 须在范围内。 */
  approachArea?: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export interface MapVisualConfig {
  /** 场景背景色，使用十六进制颜色。 */
  background: string;
  /** 可选接应车的地面位置；仅改变外观，不参与碰撞。 */
  exitVehicle?: { position: Position3 };
  /** 是否在拾取和首次被守卫发现时显示引导。 */
  guardTutorial?: boolean;
  /** 按物体类别或角色名称设置颜色。 */
  colors: Record<string, string>;
  /** 场景光照。 */
  lighting: {
    /** 半球光的天空颜色。 */
    sky: string;
    /** 半球光的地面颜色。 */
    ground: string;
    /** 半球光强度。 */
    ambientIntensity: number;
    /** 平行光颜色。 */
    sun: string;
    /** 平行光强度。 */
    sunIntensity: number;
    /** 平行光位置。 */
    sunPosition: Position3;
  };
  /** 地面网格的显示设置。 */
  grid: {
    /** 作为网格范围和高度的物体 ID。 */
    solid: string;
    /** 网格线间距，单位：米。 */
    spacing: number;
    /** 网格相对物体顶面的高度偏移，单位：米。 */
    offsetY: number;
    /** 网格颜色。 */
    color: string;
    /** 网格不透明度，范围 0 至 1。 */
    opacity: number;
  };
  /** 楼梯外观每米绘制的台阶数，不改变斜坡碰撞。 */
  stairsStepsPerUnit: number;
  /** 固定斜俯视相机的设置。 */
  camera: {
    /** 正交相机画面的垂直范围，单位：米。 */
    verticalSpan: number;
    /** 相机看向玩家脚底上方的高度，单位：米。 */
    targetHeight: number;
    /** 相机相对目标的 Y 轴偏移，单位：米。 */
    elevation: number;
    /** 相机相对目标的 Z 轴偏移，单位：米。 */
    distance: number;
    /** 相机跟随平滑系数，越大跟随越快。 */
    smooth: number;
  };
  /** 地图下方显示的图例。 */
  legend: {
    /** 图例颜色对应的 visual.colors 键。 */
    kind: string;
    /** 图例文字。 */
    label: string;
    /** 可选物体 ID；填写后在图例中显示其顶面高度。 */
    heightOf?: string;
  }[];
  /** 用于判断玩家所在层的物体，按数组顺序匹配。 */
  levels: {
    /** 可站立物体的 ID。 */
    solid: string;
    /** 所在层的显示名称。 */
    label: string;
  }[];
  /** 移动平台的状态显示文字。 */
  platformStatuses: {
    /** 移动平台物体的 ID。 */
    solid: string;
    /** 平台的显示名称。 */
    label: string;
    /** 起点和终点的停靠文字，依次填写两个。 */
    stations: string[];
    /** 去程和返程的移动文字，依次填写两个。 */
    directions: string[];
  }[];
  /** 玩家进入指定区域时需要淡出的物体。 */
  fadeAreas: {
    /** 区域 ID。 */
    area: string;
    /** 需要淡出的物体 ID 列表。 */
    solids: string[];
  }[];
  /** 按物体类别汇总显示的镜头遮挡状态。 */
  occlusionGroups: {
    /** 遮挡状态文字。 */
    label: string;
    /** 属于此组的物体类别。 */
    kinds: string[];
  }[];
}

export interface MapConfig {
  /** 地图在选关菜单中的名称。 */
  name: string;
  /** 地图的颜色、灯光、相机和显示配置。 */
  visual: MapVisualConfig;
  /** 角色可移动的 X/Z 边界，单位：米。 */
  bounds: MovementSettings['bounds'];
  /** 地图中的守卫列表；空数组表示没有守卫。 */
  guards: GuardConfig[];
  /** 关卡目标：限时撤离，或收集物品并可选撤离。 */
  game: {
    /** 限时撤离的倒计时，单位：秒。 */
    timeLimit: number;
    /** 撤离目标。 */
    exit: DemoExit;
    /** 此类型不包含收集目标。 */
    collect?: never;
  } | {
    /** 收集目标。 */
    collect: {
      /** 过关前需要收集的数量。 */
      target: number;
      /** 自动拾取的水平半径，单位：米。 */
      radius: number;
      /** 可拾取物品的位置。 */
      positions: Position3[];
    };
    /** 可选倒计时，单位：秒。 */
    timeLimit?: number;
    /** 可选撤离点；设置后须集齐物品再撤离。 */
    exit?: DemoExit;
  };
  /** 场景中的地面、墙、斜坡等物体。 */
  solids: SolidDefinition[];
  /** 自动往返的移动平台。 */
  movingPlatforms: {
    /** 平台对应的可站立盒体 ID。 */
    solid: string;
    /** 运动轴：X 为水平，Y 为垂直。 */
    axis: 'x' | 'y';
    /** 平台盒体 min 在运动轴上的终点绝对坐标，单位：米。 */
    end: number;
    /** 平台速度，单位：米/秒。 */
    speed: number;
    /** 两端停靠时间，单位：秒。 */
    wait: number;
  }[];
  /** 用于判定角色所在区域的范围。 */
  areas: DemoArea[];
  /** 初始定位点 ID；该定位点的固定位置也是玩家出生点。 */
  initialPreset: string;
  /** 自由观察模式的定位点。 */
  presets: {
    /** 地图内唯一的定位点 ID。 */
    id: string;
    /** 定位按钮的显示名称。 */
    label: string;
    /** 固定定位位置，与 platform 二选一。 */
    position?: Position3;
    /** 移动平台 ID，定位到平台当前位置，与 position 二选一。 */
    platform?: string;
  }[];
}
