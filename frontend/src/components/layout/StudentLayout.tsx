import React from 'react';
import { Award, BookOpen, CalendarDays, History, LayoutDashboard, User, XCircle } from 'lucide-react';
import { AppShell, NavItem } from './AppShell';

export function StudentLayout({ title, children }: { title: string; children: React.ReactNode }) {
  const navItems: NavItem[] = [
    { label: 'Dashboard', to: '/student', icon: <LayoutDashboard className="h-4 w-4" /> },
    { label: 'Mock Tests', to: '/student/tests', icon: <BookOpen className="h-4 w-4" /> },
    { label: 'Study Planner', to: '/student/study-planner', icon: <CalendarDays className="h-4 w-4" /> },
    { label: 'Competitive Exam Cutoffs', to: '/student/cutoffs', icon: <Award className="h-4 w-4" /> },
    { label: 'Wrong Questions', to: '/student/wrong-questions', icon: <XCircle className="h-4 w-4" /> },
    { label: 'Attempt History', to: '/student/history', icon: <History className="h-4 w-4" /> },
    { label: 'Profile', to: '/student/profile', icon: <User className="h-4 w-4" /> }
  ];

  return (
    <AppShell title={title} navItems={navItems}>
      {children}
    </AppShell>
  );
}
