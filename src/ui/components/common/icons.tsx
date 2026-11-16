/**
 * Org-Chat shared action icons — Lucide React (ISC).
 *
 * Compatibility facade keeps all 141 legacy *Icon exports and their `{ className, size }` API.
 * Legacy `size={4}` meant Tailwind w-4 h-4 = 16 CSS pixels, NOT 4px.
 * Keep this facade until all feature modules can import Lucide directly.
 * Brand/channel marks (Facebook, Zalo, Telegram) are separate and untouched.
 * Reference: https://lucide.dev/license
 */
import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Award,
  Bell,
  BellOff,
  Blocks,
  BookOpen,
  Bookmark,
  Bot,
  Box,
  Brain,
  Briefcase,
  Bug,
  Calendar,
  ChartColumn,
  ChartPie,
  Check,
  ChevronDown,
  ChevronUp,
  Circle,
  CircleCheck,
  CircleHelp,
  CircleX,
  Clipboard,
  ClipboardList,
  Clock,
  Cloud,
  Coffee,
  Columns2,
  Copy,
  CreditCard,
  Crown,
  Database,
  Diamond,
  DollarSign,
  Download,
  Ellipsis,
  ExternalLink,
  Eye,
  EyeOff,
  File,
  FileText,
  Filter,
  Flag,
  Folder,
  FolderPlus,
  Ghost,
  Gift,
  Globe,
  HardDrive,
  Hash,
  Headphones,
  Heart,
  House,
  Image,
  Inbox,
  Info,
  KeyRound,
  LayoutDashboard,
  Lightbulb,
  Link,
  Lock,
  Mail,
  MapPin,
  Maximize,
  Megaphone,
  Menu,
  MessageCircle,
  MessageSquare,
  Minimize,
  Minus,
  Monitor,
  Moon,
  Music,
  Package,
  Palette,
  PanelsTopLeft,
  Paperclip,
  Pause,
  Pencil,
  Phone,
  PhoneForwarded,
  Pin,
  Play,
  Plus,
  RefreshCw,
  Repeat2,
  Reply,
  Rocket,
  Save,
  Search,
  Send,
  Server,
  Settings,
  Share2,
  Shield,
  ShoppingCart,
  Shuffle,
  SkipForward,
  SlidersHorizontal,
  Smartphone,
  Smile,
  Sparkles,
  SquareCheck,
  Star,
  Stars,
  Store,
  Sun,
  Tag,
  Target,
  Terminal,
  ThumbsUp,
  ToggleLeft,
  ToggleRight,
  Trash2,
  TrendingDown,
  TrendingUp,
  TriangleAlert,
  Truck,
  Undo2,
  Unlink,
  Upload,
  User,
  UserPlus,
  UserRoundCheck,
  Users,
  UsersRound,
  Waves,
  Webhook,
  Wifi,
  WifiOff,
  Wrench,
  X,
  Zap,
} from 'lucide-react';

type LegacyIconProps = { className?: string; size?: number };

function legacyIcon(Icon: LucideIcon) {
  // Using SVG width/height attributes (rather than generated Tailwind classes)
  // avoids missing classes in production builds. Explicit w-*/h-* classes still win.
  function LegacyIcon({ className, size }: LegacyIconProps) {
    const pixels = (size || 5) * 4;
    return <Icon size={pixels} className={className} strokeWidth={2} aria-hidden="true" focusable="false" />;
  }
  return LegacyIcon;
}

export const DashboardIcon = legacyIcon(LayoutDashboard);
export const MessageIcon = legacyIcon(MessageSquare);
export const ChatIcon = legacyIcon(MessageSquare);
export const MessageSquareIcon = legacyIcon(MessageSquare);
export const UsersIcon = legacyIcon(Users);
export const UserIcon = legacyIcon(User);
export const UserPlusIcon = legacyIcon(UserPlus);
export const UserCheckIcon = legacyIcon(UserRoundCheck);
export const FriendsIcon = legacyIcon(UsersRound);
export const ChartIcon = legacyIcon(ChartColumn);
export const TrendingUpIcon = legacyIcon(TrendingUp);
export const TrendingDownIcon = legacyIcon(TrendingDown);
export const BarChartIcon = legacyIcon(ChartColumn);
export const PieChartIcon = legacyIcon(ChartPie);
export const CampaignIcon = legacyIcon(Send);
export const MegaphoneIcon = legacyIcon(Megaphone);
export const BellIcon = legacyIcon(Bell);
export const BellOffIcon = legacyIcon(BellOff);
export const BotIcon = legacyIcon(Bot);
export const BrainIcon = legacyIcon(Brain);
export const SparklesIcon = legacyIcon(Sparkles);
export const StarsIcon = legacyIcon(Stars);
export const TagIcon = legacyIcon(Tag);
export const LightningIcon = legacyIcon(Zap);
export const SettingsIcon = legacyIcon(Settings);
export const PaletteIcon = legacyIcon(Palette);
export const LockIcon = legacyIcon(Lock);
export const ShieldIcon = legacyIcon(Shield);
export const GlobeIcon = legacyIcon(Globe);
export const WrenchIcon = legacyIcon(Wrench);
export const FolderIcon = legacyIcon(Folder);
export const FolderPlusIcon = legacyIcon(FolderPlus);
export const FileIcon = legacyIcon(File);
export const FileTextIcon = legacyIcon(FileText);
export const ImageIcon = legacyIcon(Image);
export const PaperclipIcon = legacyIcon(Paperclip);
export const MailIcon = legacyIcon(Mail);
export const SendIcon = legacyIcon(Send);
export const InboxIcon = legacyIcon(Inbox);
export const PhoneIcon = legacyIcon(Phone);
export const PhoneForwardedIcon = legacyIcon(PhoneForwarded);
export const CheckIcon = legacyIcon(Check);
export const CheckCircleIcon = legacyIcon(CircleCheck);
export const CloseIcon = legacyIcon(X);
export const XCircleIcon = legacyIcon(CircleX);
export const AlertIcon = legacyIcon(TriangleAlert);
export const InfoIcon = legacyIcon(Info);
export const PlusIcon = legacyIcon(Plus);
export const MinusIcon = legacyIcon(Minus);
export const EditIcon = legacyIcon(Pencil);
export const TrashIcon = legacyIcon(Trash2);
export const CopyIcon = legacyIcon(Copy);
export const SearchIcon = legacyIcon(Search);
export const RefreshIcon = legacyIcon(RefreshCw);
export const ShareIcon = legacyIcon(Share2);
export const ExternalLinkIcon = legacyIcon(ExternalLink);
export const DownloadIcon = legacyIcon(Download);
export const UploadIcon = legacyIcon(Upload);
export const ReplyIcon = legacyIcon(Reply);
export const HomeIcon = legacyIcon(House);
export const MenuIcon = legacyIcon(Menu);
export const MoreHorizontalIcon = legacyIcon(Ellipsis);
export const ArrowLeftIcon = legacyIcon(ArrowLeft);
export const ArrowRightIcon = legacyIcon(ArrowRight);
export const ArrowUpIcon = legacyIcon(ArrowUp);
export const ArrowDownIcon = legacyIcon(ArrowDown);
export const ChevronUpIcon = legacyIcon(ChevronUp);
export const ChevronDownIcon = legacyIcon(ChevronDown);
export const PlayIcon = legacyIcon(Play);
export const PauseIcon = legacyIcon(Pause);
export const ShoppingCartIcon = legacyIcon(ShoppingCart);
export const PackageIcon = legacyIcon(Package);
export const TruckIcon = legacyIcon(Truck);
export const CreditCardIcon = legacyIcon(CreditCard);
export const DollarIcon = legacyIcon(DollarSign);
export const StoreIcon = legacyIcon(Store);
export const CalendarIcon = legacyIcon(Calendar);
export const ClockIcon = legacyIcon(Clock);
export const StarIcon = legacyIcon(Star);
export const HeartIcon = legacyIcon(Heart);
export const GiftIcon = legacyIcon(Gift);
export const TargetIcon = legacyIcon(Target);
export const BookmarkIcon = legacyIcon(Bookmark);
export const PinIcon = legacyIcon(Pin);
export const MapPinIcon = legacyIcon(MapPin);
export const LinkIcon = legacyIcon(Link);
export const UnlinkIcon = legacyIcon(Unlink);
export const DatabaseIcon = legacyIcon(Database);
export const BookIcon = legacyIcon(BookOpen);
export const ClipboardIcon = legacyIcon(Clipboard);
export const ClipboardListIcon = legacyIcon(ClipboardList);
export const CheckSquareIcon = legacyIcon(SquareCheck);
export const KeyIcon = legacyIcon(KeyRound);
export const RocketIcon = legacyIcon(Rocket);
export const CrownIcon = legacyIcon(Crown);
export const HardDriveIcon = legacyIcon(HardDrive);
export const TerminalIcon = legacyIcon(Terminal);
export const CoffeeIcon = legacyIcon(Coffee);
export const ServerIcon = legacyIcon(Server);
export const PluginIcon = legacyIcon(Blocks);
export const WebhookIcon = legacyIcon(Webhook);
export const WifiIcon = legacyIcon(Wifi);
export const WifiOffIcon = legacyIcon(WifiOff);
export const BoxIcon = legacyIcon(Box);
export const LayoutIcon = legacyIcon(PanelsTopLeft);
export const ColumnsIcon = legacyIcon(Columns2);
export const HashIcon = legacyIcon(Hash);
export const ActivityIcon = legacyIcon(Activity);
export const FilterIcon = legacyIcon(Filter);
export const SlidersIcon = legacyIcon(SlidersHorizontal);
export const ToggleLeftIcon = legacyIcon(ToggleLeft);
export const ToggleRightIcon = legacyIcon(ToggleRight);
export const MaximizeIcon = legacyIcon(Maximize);
export const MinimizeIcon = legacyIcon(Minimize);
export const ThumbsUpIcon = legacyIcon(ThumbsUp);
export const MessageCircleIcon = legacyIcon(MessageCircle);
export const GhostIcon = legacyIcon(Ghost);
export const BugIcon = legacyIcon(Bug);
export const ShuffleIcon = legacyIcon(Shuffle);
export const RepeatIcon = legacyIcon(Repeat2);
export const UndoIcon = legacyIcon(Undo2);
export const EyeIcon = legacyIcon(Eye);
export const EyeOffIcon = legacyIcon(EyeOff);
export const MonitorIcon = legacyIcon(Monitor);
export const SmartphoneIcon = legacyIcon(Smartphone);
export const SunIcon = legacyIcon(Sun);
export const MoonIcon = legacyIcon(Moon);
export const HeadphonesIcon = legacyIcon(Headphones);
export const AwardIcon = legacyIcon(Award);
export const WaveIcon = legacyIcon(Waves);
export const CircleIcon = legacyIcon(Circle);
export const FlagIcon = legacyIcon(Flag);
export const SmileIcon = legacyIcon(Smile);
export const BriefcaseIcon = legacyIcon(Briefcase);
export const MusicIcon = legacyIcon(Music);
export const CloudIcon = legacyIcon(Cloud);
export const SaveIcon = legacyIcon(Save);
export const LightbulbIcon = legacyIcon(Lightbulb);
export const HelpCircleIcon = legacyIcon(CircleHelp);
export const DiamondIcon = legacyIcon(Diamond);
export const SkipForwardIcon = legacyIcon(SkipForward);
