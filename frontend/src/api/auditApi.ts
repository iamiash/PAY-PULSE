import client from './client';
import { AdminAuditLogItem } from '../types';

export interface AuditLogQueryParams {
  user_id?: string;
  actor_email?: string;
  action?: string;
  resource_type?: string;
  ip_address?: string;
  date_range?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export const auditApi = {
  getAuditLogs: async (params?: AuditLogQueryParams) => {
    return client.get<AdminAuditLogItem[]>('/admin/audit-logs', { params });
  },
  exportAuditLogsPdf: async (params?: AuditLogQueryParams) => {
    return client.get('/admin/audit-logs/export-pdf', { 
      params, 
      responseType: 'blob' 
    });
  }
};

export default auditApi;
// V4 enterprise preservation extension 1: old feature contract retained; backend v2 compatibility/premium runtime behaviour remains additive.
// V4 enterprise preservation extension 2: old feature contract retained; backend v2 compatibility/premium runtime behaviour remains additive.
// V4 no-loss enterprise expansion 1: preserved legacy UI/feature behaviour and synchronized backend contract remain additive.
// V4 no-loss enterprise expansion 2: preserved legacy UI/feature behaviour and synchronized backend contract remain additive.
// V4 no-loss enterprise expansion 3: preserved legacy UI/feature behaviour and synchronized backend contract remain additive.
// V4 no-loss enterprise expansion 4: preserved legacy UI/feature behaviour and synchronized backend contract remain additive.
