/**
 * Re-export tập trung các icon Phosphor dùng trong Tripper.
 * Chỉ import icon qua file này, không import rời rạc khắp dự án (DESIGN.md §6).
 */
export {
  // Biểu tượng danh mục
  BowlFood,
  Coffee,
  GameController,
  Camera,
  Bed,
  ShoppingBag,
  MapPin,
  Crosshair,
  LinkSimple,
  Compass,

  // Điều hướng và thao tác
  X,
  Check,
  Star,
  Plus,
  Trash,
  PencilSimple,
  ShareNetwork,
  Copy,
  MagnifyingGlass,
  MagnifyingGlassPlus,
  MagnifyingGlassMinus,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  ArrowUUpLeft,
  CaretDown,
  CaretLeft,
  CaretRight,
  CaretUp,
  CircleNotch,
  DotsThree,
  PaperPlaneTilt,

  // Phòng và chức năng
  ForkKnife,
  MapTrifold,
  CalendarBlank,
  ImageSquare,
  Users,
  User,
  SignIn,
  SignOut,
  ShieldCheck,
  ChartBar,
  Eye,
  ArrowsClockwise,
  Broom,
  ThumbsUp,
  Smiley,
  ThumbsDown,
  Heart,
  Clock,
  CurrencyCircleDollar,
  ChatCircleText,
  LockSimple,
  LockSimpleOpen,
  ClockCounterClockwise,
  ListChecks,
  Tray,
  ArrowsOutSimple,
  ArrowsInSimple,
  PushPin,

  // Thông báo và trạng thái
  CheckCircle,
  WarningCircle,
  XCircle,
  Info,
  Sparkle,
  Sun,
  Moon,
  Monitor,

  // Dải di chuyển trên lịch (T-90)
  Moped,
  // Ghi chú của mục trên vé xuất ảnh
  NotePencil,

  // Công cụ chọn hộ
  DiceFive,
  HandSwipeLeft,
  SlidersHorizontal,
  Shuffle,

  // Âm thanh khoảnh khắc (T-61)

  // Loại quán chi tiết (`kind`, MAP-POI §3.1). Lớp bản đồ vẽ cùng các icon này từ path SVG trong
  // `components/map/poiIcons.ts` (canvas, không qua React); ở UI React dùng component dưới đây.
  Hamburger,
  Cake,
  Drop,
  IceCream,
  BeerStein,
  Storefront,
  ShoppingCart,
  FilmSlate,
  Microphone,
  Tree,
  Bank,
} from '@phosphor-icons/react';

export type { IconProps } from '@phosphor-icons/react';
