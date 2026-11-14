// Custom icon exports using Heroicons to avoid ad-blocker issues
// Heroicons is less likely to be blocked than lucide-react

import {
  MagnifyingGlassIcon as Search,
  ArrowUpIcon as ArrowUp,
  ArrowDownIcon as ArrowDown,
  ChevronDownIcon as ChevronDown,
  XMarkIcon as X,
  ArrowPathIcon as Loader2, // Using refresh/loading icon
  AdjustmentsHorizontalIcon as SlidersHorizontal,
  ArrowTrendingUpIcon as TrendingUp,
  ChatBubbleLeftRightIcon as Type, // Alternative for Type
  CalendarIcon as Calendar,
  StarIcon as Star,
  FilmIcon as Film,
  UserIcon as User,
  BuildingOffice2Icon as Building2,
  TvIcon as Drama, // Alternative for Drama
  VideoCameraIcon as Video,
  BriefcaseIcon as Briefcase,
  PencilIcon as PenTool,
  DocumentTextIcon as FileText,
  SpeakerWaveIcon as Volume2,
  SpeakerXMarkIcon as VolumeX,
  PauseIcon as Pause,
  StopIcon as Square,
  CameraIcon as Camera,
  MusicalNoteIcon as Music,
  PaintBrushIcon as Palette,
  SparklesIcon as Sparkles,
  CommandLineIcon as Wand2, // Alternative for Wand2
  HeartIcon as Heart,
  Cog6ToothIcon as Settings,
  UsersIcon as Users,
  ListBulletIcon as List,
  ChevronRightIcon as ChevronRight,
  ChevronLeftIcon as ChevronLeft,
  ChartBarIcon as BarChart3,
  ClockIcon as Clock,
  CheckCircleIcon as CheckCircle,
  XCircleIcon as XCircle,
  ArrowDownTrayIcon as Download,
  ExclamationCircleIcon as AlertCircle,
  ExclamationTriangleIcon as AlertTriangle,
  ArrowRightOnRectangleIcon as LogOut,
  PlayCircleIcon as PlayCircle,
  ShieldCheckIcon as Shield,
  ArrowLeftIcon as ArrowLeft,
  ServerIcon as HardDrive, // Using Server icon as alternative to HardDrive
  ChevronUpIcon as ChevronUp,
  ArrowTopRightOnSquareIcon as ExternalLink,
  BoltIcon as Zap, // Using BoltIcon for Zap
  TrashIcon as Trash2,
  ArrowPathIcon as RefreshCw,
  HomeIcon as Home,
  CircleStackIcon as Database,
  PlayIcon as Play,
  EnvelopeIcon as Mail,
  DocumentCheckIcon as Save,
  EyeIcon as Eye,
  EyeSlashIcon as EyeOff,
  PencilSquareIcon as Edit2,
  ArrowsRightLeftIcon as ToggleLeft,
  NoSymbolIcon as Ban,
  DevicePhoneMobileIcon as Smartphone,
  BellIcon as Bell,
  ServerIcon as Server,
  MagnifyingGlassIcon as SearchIcon,
  DocumentDuplicateIcon as Copy,
  InformationCircleIcon as Info,
  PlusCircleIcon as Plus,
  CheckIcon as Check,
  FunnelIcon as Filter,
  Squares2X2Icon as LayoutGrid,
  TableCellsIcon as LayoutList,
  Bars3Icon as Menu,
  BackwardIcon as SkipBack,
  ForwardIcon as SkipForward,
  EllipsisVerticalIcon as MoreVertical,
  HandThumbUpIcon as ThumbUp,
  HandThumbDownIcon as ThumbDown,
} from '@heroicons/react/24/outline';

// Solid icons for video player
import {
  PlayIcon as PlaySolid,
  PauseIcon as PauseSolid,
  StopIcon as SquareSolid,
  SpeakerWaveIcon as Volume2Solid,
  SpeakerXMarkIcon as VolumeXSolid,
  HeartIcon as HeartFilled,
  HandThumbUpIcon as ThumbUpFilled,
  HandThumbDownIcon as ThumbDownFilled,
} from '@heroicons/react/24/solid';

// For icons that don't exist in Heroicons, provide fallback components
import { ComponentProps } from 'react';

// Import TMDB icon
import { TmdbIcon } from './TmdbIcon';

// Fallback component for missing icons (currently unused)
// const FallbackIcon = ({ className, ...props }: ComponentProps<'svg'>) => (
//   <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" {...props}>
//     <circle cx="12" cy="12" r="3"/>
//   </svg>
// );

// Override icons that don't exist in Heroicons with fallbacks or close alternatives
export const Scissors = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" {...props}>
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.121 14.121L19 19m-7-7l7-7m-7 7l-2.879 2.879M12 12L9.121 9.121m0 5.758a3 3 0 10-4.243 4.243 3 3 0 004.243-4.243zm0-5.758a3 3 0 10-4.243-4.243 3 3 0 004.243 4.243z" />
  </svg>
);

// Calendar clock icon for episode air dates
export const CalendarClock = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="M200-640h560v-80H200v80Zm0 0v-80 80Zm0 560q-33 0-56.5-23.5T120-160v-560q0-33 23.5-56.5T200-800h40v-80h80v80h320v-80h80v80h40q33 0 56.5 23.5T840-720v227q-19-9-39-15t-41-9v-43H200v400h252q7 22 16.5 42T491-80H200Zm520 40q-83 0-141.5-58.5T520-240q0-83 58.5-141.5T720-440q83 0 141.5 58.5T920-240q0 83-58.5 141.5T720-40Zm67-105 28-28-75-75v-112h-40v128l87 87Z"/>
  </svg>
);

export const Shirt = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" {...props}>
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0M8 21l8 0M8 7l0 14M16 7l0 14" />
  </svg>
);

export const HardHat = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" {...props}>
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0016.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 002 8.5c0 2.29 1.51 4.04 3 5.5z" />
  </svg>
);

export const Flame = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" {...props}>
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12.876 3.333c.495.395.79.992.8 1.626.016 1.093-.566 2.105-1.526 2.652-.374.213-.81.292-1.234.224-1.153-.185-2.097-1.078-2.394-2.264-.148-.593-.13-1.218.046-1.8.338-1.115 1.294-1.971 2.456-2.2.198-.039.4-.052.598-.03a2.98 2.98 0 011.254.792z" />
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.373 7.748c.47.47.75 1.11.75 1.825 0 1.433-1.167 2.6-2.6 2.6s-2.6-1.167-2.6-2.6c0-.715.28-1.355.75-1.825" />
  </svg>
);

const MovieReel = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" {...props}>
    <circle cx="12" cy="12" r="9" strokeWidth={2} />
    <circle cx="12" cy="12" r="3" strokeWidth={2} />
    <circle cx="12" cy="5" r="1.5" strokeWidth={1.5} />
    <circle cx="12" cy="19" r="1.5" strokeWidth={1.5} />
    <circle cx="5" cy="12" r="1.5" strokeWidth={1.5} />
    <circle cx="19" cy="12" r="1.5" strokeWidth={1.5} />
    <circle cx="7.5" cy="7.5" r="1.5" strokeWidth={1.5} />
    <circle cx="16.5" cy="16.5" r="1.5" strokeWidth={1.5} />
    <circle cx="16.5" cy="7.5" r="1.5" strokeWidth={1.5} />
    <circle cx="7.5" cy="16.5" r="1.5" strokeWidth={1.5} />
  </svg>
);

export const GripVertical = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" {...props}>
    <circle cx="9" cy="12" r="1" strokeWidth={2} />
    <circle cx="9" cy="5" r="1" strokeWidth={2} />
    <circle cx="9" cy="19" r="1" strokeWidth={2} />
    <circle cx="15" cy="12" r="1" strokeWidth={2} />
    <circle cx="15" cy="5" r="1" strokeWidth={2} />
    <circle cx="15" cy="19" r="1" strokeWidth={2} />
  </svg>
);

// Flag icon for marking items (outline)
export const Flag = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24" {...props}>
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 21v-4m0 0V5a2 2 0 012-2h6.5l1 1H21l-3 6 3 6h-8.5l-1-1H5a2 2 0 00-2 2zm9-13.5V9" />
  </svg>
);

// Flag icon filled (for flagged state)
export const FlagFilled = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} fill="currentColor" viewBox="0 0 24 24" {...props}>
    <path d="M5 21V5h6.5l1 1H20l-3 6 3 6h-8.5l-1-1H7v4H5z" />
    <path d="M5 3a2 2 0 00-2 2v16h2v-4h5.5l1 1H21l-3-6 3-6H12.5l-1-1H5z" fill="currentColor" />
  </svg>
);

// Material Design Bookmark icon (outline)
export const Bookmark = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="M200-120v-640q0-33 23.5-56.5T280-840h400q33 0 56.5 23.5T760-760v640L480-240 200-120Zm80-122 200-86 200 86v-518H280v518Zm0-518h400-400Z"/>
  </svg>
);

// Material Design Bookmark icon (filled)
export const BookmarkFilled = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="M200-120v-640q0-33 23.5-56.5T280-840h400q33 0 56.5 23.5T760-760v640L480-240 200-120Z"/>
  </svg>
);

// Material Design Menu icon (hamburger menu)
const MenuIcon = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" {...props}>
    <path d="M120-240v-80h720v80H120Zm0-200v-80h720v80H120Zm0-200v-80h720v80H120Z"/>
  </svg>
);

// Material Design "menu_open" icon: hamburger with a < chevron (collapse).
// Mirror it with -scale-x-100 for the expand (>) state.
export const MenuOpenIcon = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" {...props}>
    <path d="M120-240v-80h520v80H120Zm664-40L584-480l200-200 56 56-144 144 144 144-56 56ZM120-440v-80h400v80H120Zm0-200v-80h520v80H120Z"/>
  </svg>
);

// Material Design History icon
const History = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="M480-120q-138 0-240.5-91.5T122-440h82q14 104 92.5 172T480-200q117 0 198.5-81.5T760-480q0-117-81.5-198.5T480-760q-69 0-129 32t-101 88h110v80H120v-240h80v94q51-64 124.5-99T480-840q75 0 140.5 28.5t114 77q48.5 48.5 77 114T840-480q0 75-28.5 140.5t-77 114q-48.5 48.5-114 77T480-120Zm112-192L440-464v-216h80v184l128 128-56 56Z"/>
  </svg>
);

// Replay 10 seconds icon (Material Design)
export const Replay10 = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" {...props}>
    <path d="M480-80q-75 0-140.5-28.5t-114-77q-48.5-48.5-77-114T120-440h80q0 117 81.5 198.5T480-160q117 0 198.5-81.5T760-440q0-117-81.5-198.5T480-720h-6l62 62-56 58-160-160 160-160 56 58-62 62h6q75 0 140.5 28.5t114 77q48.5 48.5 77 114T840-440q0 75-28.5 140.5t-77 114q-48.5 48.5-114 77T480-80ZM360-320v-180h-60v-60h120v240h-60Zm140 0q-17 0-28.5-11.5T460-360v-160q0-17 11.5-28.5T500-560h80q17 0 28.5 11.5T620-520v160q0 17-11.5 28.5T580-320h-80Zm20-60h40v-120h-40v120Z"/>
  </svg>
);

// Forward 30 seconds icon (Material Design)
export const Forward30 = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" {...props}>
    <path d="M300-320v-60h100v-40h-60v-40h60v-40H300v-60h120q17 0 28.5 11.5T460-520v160q0 17-11.5 28.5T420-320H300Zm240 0q-17 0-28.5-11.5T500-360v-160q0-17 11.5-28.5T540-560h80q17 0 28.5 11.5T660-520v160q0 17-11.5 28.5T620-320h-80Zm20-60h40v-120h-40v120ZM480-80q-75 0-140.5-28.5t-114-77q-48.5-48.5-77-114T120-440q0-75 28.5-140.5t77-114q48.5-48.5 114-77T480-800h6l-62-62 56-58 160 160-160 160-56-58 62-62h-6q-117 0-198.5 81.5T200-440q0 117 81.5 198.5T480-160q117 0 198.5-81.5T760-440h80q0 75-28.5 140.5t-77 114q-48.5 48.5-114 77T480-80Z"/>
  </svg>
);

// Volume Up icon (Material Design)
export const VolumeUp = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" {...props}>
    <path d="M560-131v-82q90-26 145-100t55-168q0-94-55-168T560-749v-82q124 28 202 125.5T840-481q0 127-78 224.5T560-131ZM120-360v-240h160l200-200v640L280-360H120Zm440 40v-322q47 22 73.5 66t26.5 96q0 51-26.5 94.5T560-320ZM400-606l-86 86H200v80h114l86 86v-252ZM300-480Z"/>
  </svg>
);

// Volume Down icon (Material Design)
export const VolumeDown = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" {...props}>
    <path d="M200-360v-240h160l200-200v640L360-360H200Zm440 40v-322q45 21 72.5 65t27.5 97q0 53-27.5 96T640-320ZM480-606l-86 86H280v80h114l86 86v-252ZM380-480Z"/>
  </svg>
);

// Volume Off/Muted icon (Material Design)
export const VolumeOff = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" {...props}>
    <path d="M792-56 671-177q-25 16-53 27.5T560-131v-82q14-5 27.5-10t25.5-12L480-368v208L280-360H120v-240h128L56-792l56-56 736 736-56 56Zm-8-232-58-58q17-31 25.5-65t8.5-70q0-94-55-168T560-749v-82q124 28 202 125.5T840-481q0 53-14.5 102T784-288ZM650-422l-90-90v-130q47 22 73.5 66t26.5 96q0 15-2.5 29.5T650-422ZM480-592 376-696l104-104v208Zm-80 238v-94l-72-72H200v80h114l86 86Zm-36-130Z"/>
  </svg>
);

// Fullscreen icon (Material Design)
export const Maximize = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" {...props}>
    <path d="M120-120v-200h80v120h120v80H120Zm520 0v-80h120v-120h80v200H640ZM120-640v-200h200v80H200v120h-80Zm640 0v-120H640v-80h200v200h-80Z"/>
  </svg>
);

// Fullscreen Exit icon (Material Design)
export const Minimize = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" {...props}>
    <path d="M240-120v-120H120v-80h200v200h-80Zm400 0v-200h200v80H720v120h-80ZM120-640v-80h120v-120h80v200H120Zm520 0v-200h80v120h120v80H640Z"/>
  </svg>
);

// Material Design Find & Replace icon (for torrent availability check)
const FindReplace = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="M164-560q14-103 91.5-171.5T440-800q59 0 110.5 22.5T640-716v-84h80v240H480v-80h120q-29-36-69.5-58T440-720q-72 0-127 45.5T244-560h-80Zm620 440L608-296q-36 27-78.5 41.5T440-240q-59 0-110.5-22.5T240-324v84h-80v-240h240v80H280q29 36 69.5 58t90.5 22q72 0 127-45.5T636-480h80q-5 36-18 67.5T664-352l176 176-56 56Z"/>
  </svg>
);

// Material Design Cloud Sync icon (for Plex availability check)
const CloudSync = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="M160-160v-80h109q-51-44-80-106t-29-134q0-112 68-197.5T400-790v84q-70 25-115 86.5T240-480q0 54 21.5 99.5T320-302v-98h80v240H160Zm440 0q-50 0-85-35t-35-85q0-48 33-82.5t81-36.5q17-36 50.5-58.5T720-480q53 0 91.5 34.5T858-360q42 0 72 29t30 70q0 42-29 71.5T860-160H600Zm116-360q-7-41-27-76t-49-62v98h-80v-240h240v80H691q43 38 70.5 89T797-520h-81ZM600-240h260q8 0 14-6t6-14q0-8-6-14t-14-6h-70v-50q0-29-20.5-49.5T720-400q-29 0-49.5 20.5T650-330v10h-50q-17 0-28.5 11.5T560-280q0 17 11.5 28.5T600-240Zm120-80Z"/>
  </svg>
);

// Material Design Schedule icon (for wanted earmark clock)
export const Schedule = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" {...props}>
    <path d="m612-292 56-56-148-148v-184h-80v216l172 172ZM480-80q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-400Zm0 320q133 0 226.5-93.5T800-480q0-133-93.5-226.5T480-800q-133 0-226.5 93.5T160-480q0 133 93.5 226.5T480-160Z"/>
  </svg>
);

// Material Design Download For Offline icon (for torrent availability on wanted earmark)
export const DownloadForOffline = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" viewBox="0 -960 960 960" fill="currentColor" {...props}>
    <path d="M280-280h400v-80H280v80Zm200-120 160-160-56-56-64 62v-166h-80v166l-64-62-56 56 160 160Zm0 320q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm0-320Z"/>
  </svg>
);

// Material Design Format List Bulleted icon (for Browse Lists)
const FormatListBulleted = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="M360-200v-80h480v80H360Zm0-240v-80h480v80H360Zm0-240v-80h480v80H360ZM200-160q-33 0-56.5-23.5T120-240q0-33 23.5-56.5T200-320q33 0 56.5 23.5T280-240q0 33-23.5 56.5T200-160Zm0-240q-33 0-56.5-23.5T120-480q0-33 23.5-56.5T200-560q33 0 56.5 23.5T280-480q0 33-23.5 56.5T200-400Zm0-240q-33 0-56.5-23.5T120-720q0-33 23.5-56.5T200-800q33 0 56.5 23.5T280-720q0 33-23.5 56.5T200-640Z"/>
  </svg>
);

// Material Design Notification Settings icon (for Notification Settings)
const NotificationSettings = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="M480-489Zm0 409q-33 0-56.5-23.5T400-160h160q0 33-23.5 56.5T480-80ZM160-200v-80h80v-280q0-84 50.5-149T422-793q-10 22-15.5 46t-7.5 49q-35 21-57 57t-22 81v280h320v-122q20 3 40 3t40-3v122h80v80H160Zm480-280-12-60q-12-5-22.5-10.5T584-564l-58 18-40-68 46-40q-2-13-2-26t2-26l-46-40 40-68 58 18q11-8 21.5-13.5T628-820l12-60h80l12 60q12 5 22.5 10.5T776-796l58-18 40 68-46 40q2 13 2 26t-2 26l46 40-40 68-58-18q-11 8-21.5 13.5T732-540l-12 60h-80Zm40-120q33 0 56.5-23.5T760-680q0-33-23.5-56.5T680-760q-33 0-56.5 23.5T600-680q0 33 23.5 56.5T680-600Z"/>
  </svg>
);

// Material Design Local Activity icon (for featured movies section - movie ticket)
const LocalActivity = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="m368-320 112-84 110 84-42-136 112-88H524l-44-136-44 136H300l110 88-42 136ZM160-160q-33 0-56.5-23.5T80-240v-135q0-11 7-19t18-10q24-8 39.5-29t15.5-47q0-26-15.5-47T105-556q-11-2-18-10t-7-19v-135q0-33 23.5-56.5T160-800h640q33 0 56.5 23.5T880-720v135q0 11-7 19t-18 10q-24 8-39.5 29T800-480q0 26 15.5 47t39.5 29q11 2 18 10t7 19v135q0 33-23.5 56.5T800-160H160Zm0-80h640v-102q-37-22-58.5-58.5T720-480q0-43 21.5-79.5T800-618v-102H160v102q37 22 58.5 58.5T240-480q0 43-21.5 79.5T160-342v102Zm320-240Z"/>
  </svg>
);

// Material Design TV Gen icon (for featured TV shows section)
const TvGen = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="M160-120v-80q-33 0-56.5-23.5T80-280v-440q0-33 23.5-56.5T160-800h640q33 0 56.5 23.5T880-720v440q0 33-23.5 56.5T800-200v80h-40l-26-80H227l-27 80h-40Zm0-160h640v-440H160v440Zm320-220Z"/>
  </svg>
);

// Material Design Theaters icon (for in-theaters movies section)
const Theaters = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="M160-120v-720h80v80h80v-80h320v80h80v-80h80v720h-80v-80h-80v80H320v-80h-80v80h-80Zm80-160h80v-80h-80v80Zm0-160h80v-80h-80v80Zm0-160h80v-80h-80v80Zm400 320h80v-80h-80v80Zm0-160h80v-80h-80v80Zm0-160h80v-80h-80v80ZM400-200h160v-560H400v560Zm0-560h160-160Z"/>
  </svg>
);

// Material Design Whatshot icon (for streaming movies and TV shows - hot/trending)
const Whatshot = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="M480-80q-66 0-127.5-20.5T240-160l58-58q42 29 88 43.5t94 14.5q133 0 226.5-93.5T800-480q0-133-93.5-226.5T480-800q-133 0-226.5 93.5T160-480H80q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 155.5 31.5t127 86q54.5 54.5 86 127T880-480q0 82-31.5 155t-86 127.5q-54.5 54.5-127 86T480-80ZM159-243l163-163 120 100 198-198v104h80v-240H480v80h104L438-414 318-514 117-313q11 23 19.5 37.5T159-243Zm321-237Z"/>
  </svg>
);

// Material Design Movie icon (for movie filter toggle) - using theaters icon
const MovieIcon = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="M160-120v-720h80v80h80v-80h320v80h80v-80h80v720h-80v-80h-80v80H320v-80h-80v80h-80Zm80-160h80v-80h-80v80Zm0-160h80v-80h-80v80Zm0-160h80v-80h-80v80Zm400 320h80v-80h-80v80Zm0-160h80v-80h-80v80Zm0-160h80v-80h-80v80ZM400-200h160v-560H400v560Zm0-560h160-160Z"/>
  </svg>
);

// Material Design TV icon (for TV show filter toggle)
const TVIcon = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="M320-120v-80H160q-33 0-56.5-23.5T80-280v-480q0-33 23.5-56.5T160-840h640q33 0 56.5 23.5T880-760v480q0 33-23.5 56.5T800-200H640v80H320ZM160-280h640v-480H160v480Zm0 0v-480 480Z"/>
  </svg>
);

// Material Design Hourglass icon (for pending approvals)
const Hourglass = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="M320-160h320v-120q0-66-47-113t-113-47q-66 0-113 47t-47 113v120Zm160-360q66 0 113-47t47-113v-120H320v120q0 66 47 113t113 47ZM160-80v-80h80v-120q0-61 28.5-114.5T348-480q-51-32-79.5-85.5T240-680v-120h-80v-80h640v80h-80v120q0 61-28.5 114.5T612-480q51 32 79.5 85.5T720-280v120h80v80H160Zm320-80Zm0-640Z"/>
  </svg>
);

// Material Design Person Raised Hand icon (for user requests)
const PersonRaisedHand = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="M80-40v-80h800v80H80Zm80-120v-240q-33-54-51-114.5T91-638q0-61 15.5-120T143-874q8-21 26-33.5t40-12.5q31 0 53 21t18 50l-11 91q-6 48 8.5 91t43.5 75.5q29 32.5 70 52t89 19.5q60 0 120.5 12.5T706-472q45 23 69.5 58.5T800-326v166H160Zm80-80h480v-86q0-24-12-42.5T674-398q-41-20-95-31t-99-11q-66 0-122.5-27t-96-72.5Q222-585 202-644.5T190-768q-10 30-14.5 64t-4.5 66q0 58 20.5 111.5T240-422v182Zm240-320q-66 0-113-47t-47-113q0-66 47-113t113-47q66 0 113 47t47 113q0 66-47 113t-113 47Zm0-80q33 0 56.5-23.5T560-720q0-33-23.5-56.5T480-800q-33 0-56.5 23.5T400-720q0 33 23.5 56.5T480-640ZM320-160v-37q0-67 46.5-115T480-360h160v80H480q-34 0-57 24.5T400-197v37h-80Zm160-80Zm0-480Z"/>
  </svg>
);

// Material Design Filter icons (for episode count indicators on grouped TV show cards)
const Filter1 = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="M560-360h80v-400H480v80h80v320ZM320-240q-33 0-56.5-23.5T240-320v-480q0-33 23.5-56.5T320-880h480q33 0 56.5 23.5T880-800v480q0 33-23.5 56.5T800-240H320Zm0-80h480v-480H320v480ZM160-80q-33 0-56.5-23.5T80-160v-560h80v560h560v80H160Zm160-720v480-480Z"/>
  </svg>
);

const Filter2 = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="M440-360h240v-80H520v-80h80q33 0 56.5-23.5T680-600v-80q0-33-23.5-56.5T600-760H440v80h160v80h-80q-33 0-56.5 23.5T440-520v160ZM320-240q-33 0-56.5-23.5T240-320v-480q0-33 23.5-56.5T320-880h480q33 0 56.5 23.5T880-800v480q0 33-23.5 56.5T800-240H320Zm0-80h480v-480H320v480ZM160-80q-33 0-56.5-23.5T80-160v-560h80v560h560v80H160Zm160-720v480-480Z"/>
  </svg>
);

const Filter3 = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="M440-360h160q33 0 56.5-23.5T680-440v-60q0-26-17-43t-43-17q26 0 43-17t17-43v-60q0-33-23.5-56.5T600-760H440v80h160v80h-80v80h80v80H440v80ZM320-240q-33 0-56.5-23.5T240-320v-480q0-33 23.5-56.5T320-880h480q33 0 56.5 23.5T880-800v480q0 33-23.5 56.5T800-240H320Zm0-80h480v-480H320v480ZM160-80q-33 0-56.5-23.5T80-160v-560h80v560h560v80H160Zm160-720v480-480Z"/>
  </svg>
);

const Filter4 = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="M600-360h80v-160h80v-80h-80v-160h-80v160h-80v-160h-80v240h160v160ZM320-240q-33 0-56.5-23.5T240-320v-480q0-33 23.5-56.5T320-880h480q33 0 56.5 23.5T880-800v480q0 33-23.5 56.5T800-240H320Zm0-80h480v-480H320v480ZM160-80q-33 0-56.5-23.5T80-160v-560h80v560h560v80H160Zm160-720v480-480Z"/>
  </svg>
);

const Filter5 = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="M440-360h160q33 0 56.5-23.5T680-440v-80q0-33-23.5-56.5T600-600h-80v-80h160v-80H440v240h160v80H440v80ZM320-240q-33 0-56.5-23.5T240-320v-480q0-33 23.5-56.5T320-880h480q33 0 56.5 23.5T880-800v480q0 33-23.5 56.5T800-240H320Zm0-80h480v-480H320v480ZM160-80q-33 0-56.5-23.5T80-160v-560h80v560h560v80H160Zm160-720v480-480Z"/>
  </svg>
);

const Filter6 = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="M520-360h80q33 0 56.5-23.5T680-440v-80q0-33-23.5-56.5T600-600h-80v-80h120v-80H520q-33 0-56.5 23.5T440-680v240q0 33 23.5 56.5T520-360Zm0-160h80v80h-80v-80ZM320-240q-33 0-56.5-23.5T240-320v-480q0-33 23.5-56.5T320-880h480q33 0 56.5 23.5T880-800v480q0 33-23.5 56.5T800-240H320Zm0-80h480v-480H320v480ZM160-80q-33 0-56.5-23.5T80-160v-560h80v560h560v80H160Zm160-720v480-480Z"/>
  </svg>
);

const Filter7 = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="M440-360h80l160-320v-80H440v80h160L440-360ZM320-240q-33 0-56.5-23.5T240-320v-480q0-33 23.5-56.5T320-880h480q33 0 56.5 23.5T880-800v480q0 33-23.5 56.5T800-240H320Zm0-80h480v-480H320v480ZM160-80q-33 0-56.5-23.5T80-160v-560h80v560h560v80H160Zm160-720v480-480Z"/>
  </svg>
);

const Filter8 = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="M520-360h80q33 0 56.5-23.5T680-440v-60q0-26-17-43t-43-17q26 0 43-17t17-43v-60q0-33-23.5-56.5T600-760h-80q-33 0-56.5 23.5T440-680v60q0 26 17 43t43 17q-26 0-43 17t-17 43v60q0 33 23.5 56.5T520-360Zm0-320h80v80h-80v-80Zm0 240v-80h80v80h-80ZM320-240q-33 0-56.5-23.5T240-320v-480q0-33 23.5-56.5T320-880h480q33 0 56.5 23.5T880-800v480q0 33-23.5 56.5T800-240H320Zm0-80h480v-480H320v480ZM160-80q-33 0-56.5-23.5T80-160v-560h80v560h560v80H160Zm160-720v480-480Z"/>
  </svg>
);

const Filter9Plus = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="M400-400h80q33 0 56.5-23.5T560-480v-160q0-33-23.5-56.5T480-720h-40q-33 0-56.5 23.5T360-640v40q0 33 23.5 56.5T440-520h40v40h-80v80Zm80-200h-40v-40h40v40ZM320-240q-33 0-56.5-23.5T240-320v-480q0-33 23.5-56.5T320-880h480q33 0 56.5 23.5T880-800v480q0 33-23.5 56.5T800-240H320Zm0-80h480v-480H320v480ZM160-80q-33 0-56.5-23.5T80-160v-560h80v560h560v80H160Zm160-720v480-480Zm340 360h80v-80h60v-80h-60v-80h-80v80h-80v80h80v80Z"/>
  </svg>
);

// Pin icon for pinning lists to discover page (Material Design "keep" icon)
export const Pin = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="m640-480 80 80v80H520v240l-40 40-40-40v-240H240v-80l80-80v-280h-40v-80h400v80h-40v280Zm-286 80h252l-46-46v-314H400v314l-46 46Zm126 0Z"/>
  </svg>
);

// Filled pin icon for "pinned" state
export const PinFilled = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="m640-480 80 80v80H520v240l-40 40-40-40v-240H240v-80l80-80v-280h-40v-80h400v80h-40v280Z"/>
  </svg>
);

// Material Design Trophy icon (for Award Winners collections)
export const Trophy = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="M307.69-140v-60H450v-137.08q-50.92-10.23-90-42.84-39.08-32.62-55.54-81.31-69.23-8.23-116.84-58.77Q140-570.54 140-640v-40q0-24.54 17.73-42.27Q175.46-740 200-740h93.08v-80h373.84v80H760q24.54 0 42.27 17.73Q820-704.54 820-680v40q0 69.46-47.62 120-47.61 50.54-116.84 58.77-16.46 48.69-55.54 81.31-39.08 32.61-90 42.84V-200h142.31v60H307.69Zm-14.61-385.69V-680H200v40q0 41.85 26.23 73.5t66.85 40.81Zm276.34 94.34q36.73-36.73 36.73-89.42V-760h-252.3v239.23q0 52.69 36.73 89.42 36.73 36.74 89.42 36.74 52.69 0 89.42-36.74Zm97.5-94.34q40.62-9.16 66.85-40.81Q760-598.15 760-640v-40h-93.08v154.31ZM480-577.31Z"/>
  </svg>
);

// Material Design Motion Play icon (for Continue Watching section)
const MotionPlay = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="m400-320 240-160-240-160v320Zm80 240q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-43 9-84.5t26-80.5l62 62q-8 26-12.5 51.5T160-480q0 134 93 227t227 93q134 0 227-93t93-227q0-134-93-227t-227-93q-27 0-52.5 4.5T377-783l-61-61q40-18 80-27t84-9q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80ZM220-680q-25 0-42.5-17.5T160-740q0-25 17.5-42.5T220-800q25 0 42.5 17.5T280-740q0 25-17.5 42.5T220-680Zm260 200Z"/>
  </svg>
);

// Watch status check circle (outline - for watched state)
export const CheckCircleWatched = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="m424-296 282-282-56-56-226 226-114-114-56 56 170 170Zm56 216q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm0-80q134 0 227-93t93-227q0-134-93-227t-227-93q-134 0-227 93t-93 227q0 134 93 227t227 93Zm0-320Z"/>
  </svg>
);

// Watch status check circle with notification dot (for unwatched state)
export const CheckCircleUnwatched = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg className={className} xmlns="http://www.w3.org/2000/svg" height="24px" viewBox="0 -960 960 960" width="24px" fill="currentColor" {...props}>
    <path d="M480-480Zm280-160q-50 0-85-35t-35-85q0-50 35-85t85-35q50 0 85 35t35 85q0 50-35 85t-85 35ZM480-80q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q28 0 55.5 4t54.5 12q-11 17-18 36.5T562-788q-20-6-40.5-9t-41.5-3q-134 0-227 93t-93 227q0 134 93 227t227 93q134 0 227-93t93-227q0-21-3-41.5t-9-40.5q20-3 39.5-10t36.5-18q8 27 12 54.5t4 55.5q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Zm-57-216 273-273q-20-7-37.5-17.5T625-611L424-410 310-522l-56 56 169 170Z"/>
  </svg>
);

// Re-export all the working icons
export {
  Search,
  ArrowUp,
  ArrowDown,
  ChevronDown,
  X,
  Loader2,
  SlidersHorizontal,
  TrendingUp,
  Type,
  Calendar,
  Star,
  Film,
  User,
  Building2,
  Drama,
  Video,
  Briefcase,
  PenTool,
  FileText,
  Volume2,
  Camera,
  Music,
  Palette,
  Sparkles,
  Wand2,
  Heart,
  Settings,
  Users,
  List,
  ChevronRight,
  ChevronLeft,
  BarChart3,
  Clock,
  CheckCircle,
  XCircle,
  Download,
  AlertCircle,
  AlertTriangle,
  LogOut,
  PlayCircle,
  Shield,
  ArrowLeft,
  HardDrive,
  ChevronUp,
  ExternalLink,
  Zap,
  Loader2 as Loader, // Alias for consistency
  Trash2,
  RefreshCw,
  Home,
  Database,
  Play,
  Mail,
  Save,
  MovieReel,
  Eye,
  EyeOff,
  Edit2,
  ToggleLeft,
  Ban,
  Smartphone,
  Bell,
  Server,
  SearchIcon,
  TmdbIcon as TMDBIcon, // Legacy alias for backward compatibility
  TmdbIcon,
  Copy,
  Info,
  Plus,
  Check,
  Filter,
  LayoutGrid,
  LayoutList,
  Menu,
  MenuIcon,
  History,
  FindReplace,
  CloudSync,
  FormatListBulleted,
  NotificationSettings,
  Filter1,
  Filter2,
  Filter3,
  Filter4,
  Filter5,
  Filter6,
  Filter7,
  Filter8,
  Filter9Plus,
  LocalActivity,
  TvGen,
  Theaters,
  Whatshot,
  MovieIcon,
  TVIcon,
  Hourglass,
  PersonRaisedHand,
  MotionPlay,
  Pause,
  VolumeX,
  Square,
  SkipBack,
  SkipForward,
  MoreVertical,
  ThumbUp,
  ThumbDown,
  // Solid icons for video player
  PlaySolid,
  PauseSolid,
  SquareSolid,
  Volume2Solid,
  VolumeXSolid,
  // Solid icons for taste marks
  HeartFilled,
  ThumbUpFilled,
  ThumbDownFilled,
};

export const PlusOne = ({ className, ...props }: ComponentProps<'svg'>) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 -960 960 960"
    fill="currentColor"
    className={className}
    {...props}
  >
    <path d="M360-440h80v-80h80v-80h-80v-80h-80v80h-80v80h80v80Zm320 80h80v-320h-80l-80 40v80l80-40v240ZM160-160q-33 0-56.5-23.5T80-240v-480q0-33 23.5-56.5T160-800h640q33 0 56.5 23.5T880-720v480q0 33-23.5 56.5T800-160H160Zm0-80h640v-480H160v480Zm0 0v-480 480Z" />
  </svg>
);
PlusOne.displayName = 'PlusOne';

// For type compatibility
export type LucideIcon = React.ComponentType<{
  className?: string;
  size?: number | string;
}>;