// Symbol und Farbe je Seite -- fuer "Mehr", die Seitenleiste und die Suche.
import { CalendarCheck,
  Sun, CalendarDays, Calendar, ListChecks, MessageCircle, Clapperboard, FolderOpen, Bookmark,
  Users, Target, CalendarRange, ReceiptEuro, Wallet, BarChart3, TrendingUp, UserRound, Mail,
  Settings, Trash2, Building2, ChevronRight, LayoutGrid, BookOpen, Megaphone, Flame, Compass, GraduationCap, FolderArchive, Scissors, Euro, Timer, Tv, CloudUpload,
  Mic,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export const SYMBOL: Record<string, LucideIcon> = {
  '/': Sun, '/automatik': Compass, '/anleitung': GraduationCap, '/plan': CalendarDays, '/kalender': Calendar, '/aufgaben': ListChecks, '/zentrale': Mic, '/chat': MessageCircle,
  '/ofen': Flame, '/produktion': Clapperboard, '/medien': FolderOpen, '/lexikon': BookOpen, '/inspirationen': Bookmark,
  '/kunden': Users, '/leads': Target, '/termine': CalendarCheck, '/brand': Megaphone,
  '/monate': CalendarRange, '/rechnungen': ReceiptEuro, '/finanzen': Wallet, '/firma': Building2, '/dokumente': FolderArchive,
  '/analyse': BarChart3, '/leistung': TrendingUp, '/umsatz': Euro, '/werkstatt': Scissors,
  '/team': UserRound, '/zeiten': Timer, '/postfach': Mail,
  '/einstellungen': Settings, '/papierkorb': Trash2, '/mehr': LayoutGrid, '/tv': Tv, '/upload': CloudUpload,
}

/** Farben wie in den iPhone-Einstellungen: ein Farbton je Bereich. */
export const FARBE: Record<string, string> = {
  '/': 'glut', '/automatik': 'tinte', '/anleitung': 'blau', '/plan': 'glut', '/kalender': 'rot', '/aufgaben': 'gelb', '/zentrale': 'glut', '/chat': 'gruen',
  '/ofen': 'glut', '/produktion': 'lila', '/medien': 'blau', '/lexikon': 'gelb', '/inspirationen': 'pink',
  '/kunden': 'blau', '/leads': 'tuerkis', '/termine': 'gruen', '/brand': 'pink',
  '/monate': 'gruen', '/rechnungen': 'gruen', '/finanzen': 'gruen', '/firma': 'gruen', '/dokumente': 'blau',
  '/analyse': 'lila', '/leistung': 'tuerkis', '/umsatz': 'gruen', '/werkstatt': 'glut',
  '/team': 'glut', '/zeiten': 'lila', '/postfach': 'blau',
  '/einstellungen': 'grau', '/papierkorb': 'grau', '/tv': 'tinte', '/upload': 'gruen',
}

export function symbolVon(pfad: string): LucideIcon { return SYMBOL[pfad] ?? ChevronRight }
export function farbeVon(pfad: string): string { return FARBE[pfad] ?? 'grau' }
