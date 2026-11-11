import { Drama, Video, Briefcase, PenTool, FileText, Volume2, Camera, Scissors, Music, Palette, Shirt, Sparkles, Wand2, HardHat } from '../shared/components/ui/icons';

export const GENRE_MAP: { [key: number]: string } = {
  28: 'Action',
  12: 'Adventure', 
  16: 'Animation',
  35: 'Comedy',
  80: 'Crime',
  99: 'Documentary',
  18: 'Drama',
  10751: 'Family',
  14: 'Fantasy',
  36: 'History',
  27: 'Horror',
  10402: 'Music',
  9648: 'Mystery',
  10749: 'Romance',
  878: 'Sci-Fi',
  10770: 'TV Movie',
  53: 'Thriller',
  10752: 'War',
  37: 'Western'
};

export const JOB_ICONS: { [key: string]: React.ComponentType<{ className?: string }> } = {
  'Actor': Drama,
  'Director': Video,
  'Producer': Video,
  'Executive Producer': Briefcase,
  'Writer': PenTool,
  'Screenplay': FileText,
  'Sound': Volume2,
  'Cinematography': Camera,
  'Editor': Scissors,
  'Music': Music,
  'Art Direction': Palette,
  'Costume Design': Shirt,
  'Makeup': Sparkles,
  'Visual Effects': Wand2,
  'Crew': HardHat,
  'Cast': Drama
};

export const JOB_DISPLAY_NAMES: { [key: string]: string } = {
  'Actor': 'Actor',
  'Director': 'Director',
  'Producer': 'Producer',
  'Executive Producer': 'Executive Producer',
  'Writer': 'Writer',
  'Screenplay': 'Screenplay',
  'Sound': 'Sound',
  'Cinematography': 'Cinematography',
  'Editor': 'Editor',
  'Music': 'Music',
  'Art Direction': 'Art Direction',
  'Costume Design': 'Costume Design',
  'Makeup': 'Makeup',
  'Visual Effects': 'Visual Effects',
  'Crew': 'Crew',
  'Cast': 'Cast'
};