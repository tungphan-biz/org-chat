import { Calendar as LucideCalendar, ChartLine as LucideChartLine, FileText as LucideFileText, LayoutGrid as LucideLayoutGrid, ShieldCheck as LucideShieldCheck, SquareCheck as LucideSquareCheck, Users as LucideUsers } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useErpEvents } from '@/hooks/erp/useErpEvents';
import { useErpPermissions } from '@/hooks/erp/useErpContext';
import { useEmployeeStore } from '@/store/employee/employeeStore';
import { useErpEmployeeStore } from '@/store/erp/erpEmployeeStore';
import TaskBoardPage from './tasks/TaskBoardPage';
import TaskInboxPage from './tasks/TaskInboxPage';
import CalendarPage from './calendar/CalendarPage';
import NotesPage from './notes/NotesPage';
import HrmPage from './hrm/HrmPage';
import ErpReportsPage from './reports/ErpReportsPage';
import ErpSettingsPage from './settings/ErpSettingsPage';
import { SettingsIcon } from '@/components/common/icons';

type ErpSubView = 'inbox' | 'tasks' | 'calendar' | 'notes' | 'hrm' | 'reports' | 'settings';

export default function ErpPage() {
  const [subView, setSubView] = useState<ErpSubView>('inbox');
  const perms = useErpPermissions();
  const loadEmployees = useEmployeeStore(s => s.loadEmployees);
  const loadProfiles = useErpEmployeeStore(s => s.loadProfiles);

  // Mount ERP realtime event listeners once
  useErpEvents();

  useEffect(() => {
    loadEmployees();
    loadProfiles();
  }, [loadEmployees, loadProfiles]);

  // Allow the global feature launcher to open a specific ERP section.
  useEffect(() => {
    const handler = (event: Event) => {
      const next = (event as CustomEvent).detail?.subView as ErpSubView | undefined;
      if (next && ['inbox', 'tasks', 'calendar', 'notes', 'hrm', 'reports', 'settings'].includes(next)) {
        setSubView(next);
      }
    };
    window.addEventListener('nav:erp', handler);
    return () => window.removeEventListener('nav:erp', handler);
  }, []);

  const navItems: { id: ErpSubView; label: string; icon: React.ReactNode; show?: boolean }[] = [
    {
      id: 'inbox',
      label: 'Của tôi',
      icon: (
        <LucideShieldCheck width="16" height="16" fill="none" strokeWidth="2" aria-hidden="true" />
      ),
    },
    {
      id: 'tasks',
      label: 'Task',
      icon: (
        <LucideSquareCheck width="16" height="16" fill="none" strokeWidth="2" aria-hidden="true" />
      ),
    },
    {
      id: 'calendar',
      label: 'Lịch',
      icon: (
        <LucideCalendar width="16" height="16" fill="none" strokeWidth="2" aria-hidden="true" />
      ),
    },
    {
      id: 'notes',
      label: 'Note',
      icon: (
        <LucideFileText width="16" height="16" fill="none" strokeWidth="2" aria-hidden="true" />
      ),
    },
    {
      id: 'hrm',
      label: 'Nhân sự',
      show: perms.can('erp.access'),
      icon: (
        <LucideUsers width="16" height="16" fill="none" strokeWidth="2" aria-hidden="true" />
      ),
    },
    {
      id: 'reports',
      label: 'Báo cáo',
      show: perms.role === 'owner' || perms.role === 'admin',
      icon: (
        <LucideChartLine width="16" height="16" fill="none" strokeWidth="2" aria-hidden="true" />
      ),
    },
    {
      // Thông báo qua Zalo…: owner / admin
      id: 'settings',
      label: 'Cài đặt',
      show: perms.can('settings.erp'),
      icon: <SettingsIcon className="w-4 h-4" />,
    },
  ];

  return (
    <div className="flex flex-col h-full bg-background overflow-hidden">
      {/* ERP top navigation */}
      <div className="flex items-center gap-1 px-4 py-2 border-b border-border/60 bg-card flex-shrink-0">
        <div className="flex items-center gap-1.5 mr-4">
          <span className="text-blue-400">
            <LucideLayoutGrid width="18" height="18" fill="none" strokeWidth="2" aria-hidden="true" />
          </span>
          <span className="text-foreground font-semibold text-sm">Quản lý công việc</span>
        </div>

        {navItems.filter(i => i.show !== false).map(item => (
          <button
            key={item.id}
            onClick={() => setSubView(item.id)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              subView === item.id
                ? 'bg-blue-600 text-white'
                : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground'
            }`}
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-hidden">
        {subView === 'inbox' && <TaskInboxPage />}
        {subView === 'tasks' && <TaskBoardPage />}
        {subView === 'calendar' && <CalendarPage />}
        {subView === 'notes' && <NotesPage />}
        {subView === 'hrm' && <HrmPage />}
        {subView === 'reports' && <ErpReportsPage />}
        {/* Mở từ trình mở nhanh mà không có quyền → về "Của tôi" */}
        {subView === 'settings' && (perms.can('settings.erp') ? <ErpSettingsPage /> : <TaskInboxPage />)}
      </div>
    </div>
  );
}

