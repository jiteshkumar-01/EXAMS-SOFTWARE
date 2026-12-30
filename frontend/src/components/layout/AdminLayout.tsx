import React, { useEffect, useState } from 'react';
import {
  Activity,
  Award,
  CalendarDays,
  FilePlus2,
  FileText,
  LayoutDashboard,
  Lock,
  Users
} from 'lucide-react';
import { AppShell, NavItem } from './AppShell';
import { api } from '../../services/api';
import { TestAttempt } from '../../types';

export function AdminLayout({ title, children }: { title: string; children: React.ReactNode }) {
  const [lockedCount, setLockedCount] = useState(0);

  useEffect(() => {
    api
      .get<TestAttempt[]>('/api/admin/attempts/locked')
      .then((list) => setLockedCount(list.length))
      .catch(() => {});
  }, []);

  const navItems: NavItem[] = [
    { label: 'Dashboard', to: '/admin', icon: <LayoutDashboard className="h-4 w-4" /> },
    { label: 'Live Monitor', to: '/admin/monitor', icon: <Activity className="h-4 w-4" /> },
    { label: 'Upload PDF Test', to: '/admin/upload', icon: <FilePlus2 className="h-4 w-4" /> },
    { label: 'Mock Tests', to: '/admin/tests', icon: <FileText className="h-4 w-4" /> },
    { label: 'Study Timetables', to: '/admin/timetables', icon: <CalendarDays className="h-4 w-4" /> },
    { label: 'SSC GD Cutoffs', to: '/admin/cutoffs', icon: <Award className="h-4 w-4" /> },
    {
      label: 'Locked & Violations',
      to: '/admin/locked',
      icon: <Lock className="h-4 w-4" />,
      badge: lockedCount
    },
    { label: 'Students', to: '/admin/students', icon: <Users className="h-4 w-4" /> }
  ];

  return (
    <AppShell title={title} navItems={navItems}>
      {children}
    </AppShell>
  );
}
