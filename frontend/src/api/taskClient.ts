import { apiClient, type CreateTaskPayload, type TaskFilters, type UpdateTaskPayload } from '../services/apiClient';
import type { Task, TaskListResponse } from '../types/task';

export type { CreateTaskPayload, UpdateTaskPayload, TaskFilters };

export const taskClient = {
  getTasks(filters?: TaskFilters): Promise<TaskListResponse> {
    return apiClient.getTasks(filters);
  },
  getTask(id: number): Promise<Task> {
    return apiClient.getTasks().then((res) => {
      const found = res.items.find((t) => t.id === id);
      if (!found) throw new Error('Task not found');
      return found;
    });
  },
  createTask(payload: CreateTaskPayload): Promise<Task> {
    return apiClient.createTask(payload);
  },
  updateTask(id: number, payload: UpdateTaskPayload): Promise<Task> {
    return apiClient.updateTask(id, payload);
  },
  deleteTask(id: number): Promise<void> {
    return apiClient.deleteTask(id);
  },
};
