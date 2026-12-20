export type TaskStatus = 'todo' | 'in_progress' | 'review' | 'done';
export type TaskPriority = 'low' | 'medium' | 'high' | 'critical';

export interface Task {
  id: number;
  title: string;
  description?: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  due_date?: string | null;
  project_id?: number | null;
  feature_id?: number | null;
  assignee_name?: string | null;
  is_client_visible: boolean;
  completed_at?: string | null;
  created_at: string;
  updated_at: string;
  project_name?: string | null;
  feature_title?: string | null;
}

export interface TaskListResponse {
  items: Task[];
  total: number;
}
