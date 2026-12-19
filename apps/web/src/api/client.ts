import type {
  AiAnalysisRequest,
  AiAnalysisResponse,
  AiChatRequest,
  AppNotification,
  AuthUser,
  DockerHostResource,
  Execution,
  ExecutionDetail,
  ExecutionLogChunk,
  PlaywrightTemplate,
  PlaywrightTemplateFormData,
  Project,
  ProjectFormData,
  RunnerCapacity,
  RunnerCapacityFormData,
  RunnerCleanupResult,
  RunnerContainer,
  RunnerOperationLog,
  RunTestOptions,
  ScenarioTree,
  ScenarioUsageRequest,
  ScaffoldResult,
  AiAvailability,
  AiUsageSummary,
  ServiceHealth,
  SiteCheckResult,
  User,
  ProjectMember,
  UserCandidate,
  RunningAnalysis,
  SiteMap,
  SiteMapNodeDetail,
  ChatSession,
  ChatMessage,
  ChatStreamEvent,
  ChatUiAction,
  PermissionDecision,
  UserLevel,
  RecorderAction,
  RecorderCode,
  RecorderStartRequest,
  RecorderState,
  RecordedStep,
} from '@/types';
import { parseChatStreamEvent, readSseStream } from '@/lib/sseParser';

/**
 * AIT Brief 근거 검토 (결함 펼침). 서버가 실제 결함 · 계획으로 근거를 만들고, 로컬 Python 어댑터(Deep Agents)가 판단한다.
 * status: DISABLED(어댑터 미연결) · NOT_ANALYZED · PENDING(PM 결정 대기) · APPROVED(로컬 발신함 1건) · REJECTED · CANCELLED ·
 * EXPIRED · STALE(최신 결과가 바뀌어 저장 안 함) · BUNDLED · SILENT · DEFERRED(근거 부족) · CORRECTED(후속 성공).
 */
export type AitBriefPreferences = { preference: '전체' | '핵심'; autoReview: boolean };
export type AitBriefStatus =
  | 'DISABLED' | 'NOT_ANALYZED' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'EXPIRED' | 'STALE'
  | 'BUNDLED' | 'SILENT' | 'DEFERRED' | 'CORRECTED';
/** 어댑터가 만든 카드. observation 은 서버가 정리해 보낸 근거 원본(모델이 바꾸지 못한다), model 이 '모의'면 모의 판단 */
export type AitBriefCard = {
  ids?: string[];
  action?: string;
  reason?: string;
  uncertainty?: string;
  question?: string;
  conflict?: boolean;
  model?: string;
  tools?: string[];
  changes?: string[];
  retest?: string;
  error?: string;
  observation?: Partial<Record<'id' | 'expected' | 'check' | 'assertion' | 'step' | 'result' | 'owner', string | null>>;
};
export type AitBriefView = {
  requestId: string;
  status: AitBriefStatus;
  /** 결함이 아직 미해결이고 카드가 지금 근거와 같다 */
  fresh: boolean;
  /** PM · 관리자 */
  canDecide: boolean;
  saved: boolean;
  card: AitBriefCard | null;
};

const TOKEN_KEY = 'playops_token';
const USER_KEY = 'playops_user';

// repositoryToken은 write-only 필드다. 빈 문자열이면 "변경 없음"을 의미하므로
// 전송 페이로드에서 아예 제외해 서버가 기존에 저장된 토큰을 그대로 유지하도록 한다.
function serializeProjectForm(data: ProjectFormData | Partial<ProjectFormData>): string {
  return JSON.stringify(data, (key, value) =>
    (key === 'repositoryToken' || key === 'sourceRepositoryToken') && value === '' ? undefined : value
  );
}

/**
 * 서버가 돌려준 오류. 상태 코드(status)와 서버가 붙인 오류 코드(code, 예: RECORDER_CLOSED)로
 * 갈라 안내해야 할 때 쓴다.
 */
export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

/** 오류 응답 본문 `{ message, error: { code } }` 에서 ApiError 를 만든다. 본문이 JSON 이 아니어도 status 는 남긴다. */
async function toApiError(res: Response, fallback?: string): Promise<ApiError> {
  const body = await res.json().catch(() => ({}));
  const code = typeof body?.error?.code === 'string' ? body.error.code : undefined;
  return new ApiError(body?.message || fallback || `서버 응답 오류 (HTTP ${res.status})`, res.status, code);
}

type ApiRequestInit = RequestInit & {
  auth?: boolean;
};

export function getStoredAuth(): AuthUser | null {
  const token = localStorage.getItem(TOKEN_KEY);
  const raw = localStorage.getItem(USER_KEY);
  if (!token || !raw) return null;
  try {
    const { username, role } = JSON.parse(raw);
    return { token, username, role };
  } catch {
    return null;
  }
}

export function setStoredAuth(auth: AuthUser) {
  localStorage.setItem(TOKEN_KEY, auth.token);
  localStorage.setItem(USER_KEY, JSON.stringify({ username: auth.username, role: auth.role }));
}

export function clearStoredAuth() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

type LoginResult = { token: string; username: string; role: AuthUser['role']; passwordChangeRequired?: boolean };

async function request<T>(path: string, options: ApiRequestInit = {}): Promise<T> {
  const { auth: includeAuth = true, ...fetchOptions } = options;
  const auth = getStoredAuth();
  const headers = new Headers(fetchOptions.headers);

  if (includeAuth && auth?.token) {
    headers.set('Authorization', `Bearer ${auth.token}`);
  }

  if (!(fetchOptions.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(path, { ...fetchOptions, headers, credentials: 'omit' });

  if (res.status === 401) {
    // 로그인처럼 토큰 없이 부르는 요청은 화면을 옮기지 않고 오류만 돌려준다.
    // (그러지 않으면 비밀번호를 틀렸을 때 페이지가 새로고침되어 오류가 보이지 않는다)
    if (!includeAuth) {
      const err = await res.json().catch(() => ({ message: '' }));
      throw new Error(err.message || '사용자명 또는 비밀번호가 올바르지 않습니다.');
    }
    clearStoredAuth();
    window.location.href = '/login';
    throw new Error('Unauthorized');
  }

  // 기본 비밀번호(admin) 계정은 비밀번호를 바꾸기 전에 다른 API 를 못 쓴다 (3-1 보안)
  if (res.status === 403 && window.location.pathname !== '/change-password') {
    const body = await res.clone().json().catch(() => null);
    if (body?.error?.code === 'PASSWORD_CHANGE_REQUIRED') {
      window.location.href = '/change-password';
      throw new Error('비밀번호를 바꾼 뒤 사용할 수 있습니다.');
    }
  }

  if (!res.ok) {
    // 터널(Cloudflare)이 502·504 를 자기 HTML 페이지로 바꾸면 서버가 보낸 메시지가 사라진다.
    // 그때도 빈 오류가 되지 않게 상태 코드를 남긴다.
    throw await toApiError(res);
  }

  if (res.status === 204) return undefined as T;

  const text = await res.text();
  if (!text) return undefined as T;
  return JSON.parse(text) as T;
}

export const api = {
  login: (username: string, password: string) =>
    request<LoginResult>('/api/auth/login', {
      method: 'POST',
      auth: false,
      body: JSON.stringify({ username, password }),
    }),

  /** 회원가입: 가입 즉시 팀원으로 로그인된다 */
  signup: (username: string, name: string, password: string) =>
    request<{ token: string; username: string; role: AuthUser['role'] }>('/api/auth/signup', {
      method: 'POST',
      auth: false,
      body: JSON.stringify({ username, name, password }),
    }),

  /** "게스트로 시작": 서버의 게스트 팀원 계정으로 들어간다 (비밀번호는 서버만 안다) */
  guestLogin: () =>
    request<LoginResult>('/api/auth/guest', {
      method: 'POST',
      auth: false,
    }),

  /** 본인 비밀번호 변경. 다른 기기의 로그인은 끊기고 새 토큰을 받는다. */
  changePassword: (currentPassword: string, newPassword: string) =>
    request<LoginResult>('/api/auth/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  /** 내 전역 역할 + 프로젝트별 역할 (lib/access) */
  getMe: () => request<import('@/lib/access').Me>('/api/auth/me'),

  /** 프로젝트 멤버 (설정 › 팀원) */
  members: {
    list: (projectId: string) => request<ProjectMember[]>(`/api/projects/${projectId}/members`),
    candidates: (projectId: string, q: string) =>
      request<UserCandidate[]>(`/api/projects/${projectId}/members/candidates?q=${encodeURIComponent(q)}`),
    add: (projectId: string, userId: number, role: ProjectMember['role']) =>
      request<ProjectMember>(`/api/projects/${projectId}/members`, {
        method: 'POST',
        body: JSON.stringify({ userId, role }),
      }),
    changeRole: (projectId: string, userId: number, role: ProjectMember['role']) =>
      request<void>(`/api/projects/${projectId}/members/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      }),
    remove: (projectId: string, userId: number) =>
      request<void>(`/api/projects/${projectId}/members/${userId}`, { method: 'DELETE' }),
  },

  /** 공지사항 (#116). 읽기는 누구나, 쓰기는 관리자 */
  notices: {
    list: () => request<import('@/types').Notice[]>('/api/notices'),
    create: (data: import('@/types').NoticeRequest) =>
      request<import('@/types').Notice>('/api/notices', { method: 'POST', body: JSON.stringify(data) }),
    update: (id: number, data: import('@/types').NoticeRequest) =>
      request<import('@/types').Notice>(`/api/notices/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
    remove: (id: number) => request<void>(`/api/notices/${id}`, { method: 'DELETE' }),
  },

  getServiceHealth: () =>
    request<ServiceHealth>('/api/health/services', { auth: false }),

  logout: () =>
    request<void>('/api/auth/logout', { method: 'POST' }),

  getNotifications: () => request<AppNotification[]>('/api/notifications'),
  deleteNotification: (id: number) => request<void>(`/api/notifications/${id}`, { method: 'DELETE' }),
  deleteAllNotifications: () => request<void>('/api/notifications', { method: 'DELETE' }),

  getProjects: () => request<Project[]>('/api/projects'),
  getAiAvailability: () =>
    request<AiAvailability>('/api/ai/availability'),

  getAiUsage: (days = 30) =>
    request<AiUsageSummary>(`/api/ai/usage?days=${days}`),

  checkSite: (url: string) =>
    request<SiteCheckResult>(`/api/projects/site-check?url=${encodeURIComponent(url)}`),

  getProject: (id: string) => request<Project>(`/api/projects/${id}`),

  getSiteMap: (projectId: string) =>
    request<SiteMap>(`/api/projects/${projectId}/sitemap`),

  /** 구조 탭 확인 지도: 화면 · 전환 · 테스트 흐름이 어디까지 확인됐고 어디서 막혔는지 */
  getSiteMapCoverage: (projectId: string) =>
    request<import('@/types').Coverage>(`/api/projects/${projectId}/sitemap/coverage`),

  // token 은 write-only: undefined 면 기존 토큰 유지, 값을 주면 교체.
  // appRoot: 빈 문자열이면 지운다 (모노레포 앱 폴더)
  updateSiteMapSource: (projectId: string, source: { url: string; branch: string; token?: string; appRoot?: string }) =>
    request<SiteMap>(`/api/projects/${projectId}/sitemap/source`, {
      method: 'PUT',
      body: JSON.stringify(source),
    }),

  getSiteMapNode: (projectId: string, routeKey: string) =>
    request<SiteMapNodeDetail>(`/api/projects/${projectId}/sitemap/node?route=${encodeURIComponent(routeKey)}`),

  /** 사용자가 직접 화면 노드를 추가하거나 수정한다 */
  addSiteMapNode: (
    projectId: string,
    data: {
      routeKey: string;
      title?: string;
      url?: string;
      authRequired?: boolean;
      note?: string;
      fromRouteKey?: string;
      edgeLabel?: string;
    }
  ) =>
    request<SiteMap>(`/api/projects/${projectId}/sitemap/node`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  /** 제외 표시와 메모. 값을 준 항목만 바꾼다 */
  updateSiteMapNode: (projectId: string, routeKey: string, edit: { excluded?: boolean; note?: string }) =>
    request<SiteMapNodeDetail>(`/api/projects/${projectId}/sitemap/node?route=${encodeURIComponent(routeKey)}`, {
      method: 'PATCH',
      body: JSON.stringify(edit),
    }),

  /** 화면 노드와 연결된 전환 · 메모를 삭제한다 */
  deleteSiteMapNode: (projectId: string, routeKey: string) =>
    request<SiteMap>(`/api/projects/${projectId}/sitemap/node?route=${encodeURIComponent(routeKey)}`, {
      method: 'DELETE',
    }),

  getRunningAnalyses: () => request<RunningAnalysis[]>('/api/sitemap/running'),

  analyzeSiteMap: (projectId: string) =>
    request<SiteMap>(`/api/projects/${projectId}/sitemap/analyze`, { method: 'POST' }),

  /** 소스 저장소 없이 대상 사이트 주소로 화면을 탐색한다 */
  analyzeSiteMapByUrl: (
    projectId: string,
    login?: { loginUrl?: string; loginId?: string; loginPassword?: string }
  ) =>
    request<SiteMap>(`/api/projects/${projectId}/sitemap/analyze-url`, {
      method: 'POST',
      ...(login ? { body: JSON.stringify(login) } : {}),
    }),

  fetchSiteMapScreenshot: async (projectId: string, routeKey: string): Promise<Blob> => {
    const auth = getStoredAuth();
    const headers = new Headers();
    if (auth?.token) {
      headers.set('Authorization', `Bearer ${auth.token}`);
    }
    const res = await fetch(
      `/api/projects/${projectId}/sitemap/screenshot?route=${encodeURIComponent(routeKey)}`,
      { headers }
    );
    if (!res.ok) {
      throw new Error(`스크린샷 조회 실패 (${res.status})`);
    }
    return res.blob();
  },

  createProject: (data: ProjectFormData) =>
    request<Project>('/api/projects', { method: 'POST', body: serializeProjectForm(data) }),

  updateProject: (id: string, data: Partial<ProjectFormData>) =>
    request<Project>(`/api/projects/${id}`, { method: 'PUT', body: serializeProjectForm(data) }),

  deleteProject: (id: string) =>
    request<void>(`/api/projects/${id}`, { method: 'DELETE' }),

  startDocker: (id: string) =>
    request<Project>(`/api/projects/${id}/docker/start`, { method: 'POST' }),

  stopDocker: (id: string) =>
    request<Project>(`/api/projects/${id}/docker/stop`, { method: 'POST' }),

  getDockerLogs: (id: string) =>
    request<RunnerOperationLog>(`/api/projects/${id}/docker/logs`),

  getAuthState: (id: string) =>
    request<import('@/types').AuthStateStatus>(`/api/projects/${id}/auth-state`),

  clearAuthState: (id: string) =>
    request<void>(`/api/projects/${id}/auth-state`, { method: 'DELETE' }),

  getRunnerContainers: () =>
    request<RunnerContainer[]>('/api/projects/docker/runners'),

  getDockerContainers: () =>
    request<RunnerContainer[]>('/api/projects/docker/containers'),

  getRunnerCapacity: () =>
    request<RunnerCapacity>('/api/projects/docker/runner-capacity'),

  getDockerHostResources: () =>
    request<DockerHostResource>('/api/projects/docker/host-resources'),

  updateRunnerCapacity: (data: RunnerCapacityFormData) =>
    request<RunnerCapacity>('/api/projects/docker/runner-capacity', {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  reconcileRunnerContainers: () =>
    request<RunnerContainer[]>('/api/projects/docker/runners/reconcile', { method: 'POST' }),

  cleanupRunnerContainers: (containerNames?: string[], onlyUnused = true) =>
    request<RunnerCleanupResult>('/api/projects/docker/runners', {
      method: 'DELETE',
      body: JSON.stringify({ containerNames: containerNames ?? [], onlyUnused }),
    }),

  listFiles: (id: string) => request<string[]>(`/api/projects/${id}/files`),

  uploadZip: (id: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<{ message: string }>(`/api/projects/${id}/files/upload`, {
      method: 'POST',
      body: form,
      headers: {},
    });
  },

  getUsers: () => request<User[]>('/api/users'),

  createUser: (data: { username: string; password: string; role: User['role'] }) =>
    request<User>('/api/users', { method: 'POST', body: JSON.stringify(data) }),

  updateUser: (id: number, data: { role?: User['role']; password?: string }) =>
    request<User>(`/api/users/${id}`, { method: 'PUT', body: JSON.stringify(data) }),

  deleteUser: (id: number) =>
    request<void>(`/api/users/${id}`, { method: 'DELETE' }),

  revokeUserSessions: (id: number) =>
    request<void>(`/api/users/${id}/sessions`, { method: 'DELETE' }),

  getUserAuditLog: () => request<import('@/types').UserAuditLog[]>('/api/users/audit-log'),

  getTemplates: () => request<PlaywrightTemplate[]>('/api/templates'),

  getTemplate: (id: string) => request<PlaywrightTemplate>(`/api/templates/${id}`),

  createTemplate: (data: PlaywrightTemplateFormData) =>
    request<PlaywrightTemplate>('/api/templates', { method: 'POST', body: JSON.stringify(data) }),

  cloneTemplate: (sourceId: string, data: PlaywrightTemplateFormData) =>
    request<PlaywrightTemplate>(`/api/templates/${sourceId}/clone`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  updateTemplate: (id: string, data: Omit<PlaywrightTemplateFormData, 'id'>) =>
    request<PlaywrightTemplate>(`/api/templates/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ id, ...data }),
    }),

  deleteTemplate: (id: string) =>
    request<void>(`/api/templates/${id}`, { method: 'DELETE' }),

  getTemplateFile: (templateId: string, path: string) =>
    request<{ path: string; content: string }>(
      `/api/templates/${templateId}/files?path=${encodeURIComponent(path)}`
    ),

  saveTemplateFile: (templateId: string, path: string, content: string) =>
    request<PlaywrightTemplate>(
      `/api/templates/${templateId}/files?path=${encodeURIComponent(path)}`,
      { method: 'PUT', body: JSON.stringify({ content }) }
    ),

  deleteTemplateFile: (templateId: string, path: string) =>
    request<PlaywrightTemplate>(
      `/api/templates/${templateId}/files?path=${encodeURIComponent(path)}`,
      { method: 'DELETE' }
    ),

  downloadTemplateSource: async (templateId: string): Promise<Blob> => {
    const auth = getStoredAuth();
    const headers = new Headers();
    if (auth?.token) {
      headers.set('Authorization', `Bearer ${auth.token}`);
    }
    const res = await fetch(`/api/templates/${templateId}/source.zip`, { headers });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ message: res.statusText }));
      throw new Error(err.message ?? 'Template source download failed');
    }
    return res.blob();
  },

  scaffoldProject: (projectId: string, templateId?: string, overwrite?: boolean) =>
    request<ScaffoldResult>(`/api/projects/${projectId}/scaffold`, {
      method: 'POST',
      body: JSON.stringify({ templateId, overwrite: overwrite ?? false }),
    }),

  readProjectFile: (projectId: string, path: string) =>
    request<{ path: string; content: string }>(
      `/api/projects/${projectId}/files/content?path=${encodeURIComponent(path)}`
    ),

  saveProjectFile: (projectId: string, path: string, content: string) =>
    request<{ path: string; content: string }>(
      `/api/projects/${projectId}/files/content?path=${encodeURIComponent(path)}`,
      { method: 'PUT', body: JSON.stringify({ content }) }
    ),

  aiEditAssist: (
    projectId: string,
    data: { filePath: string; currentContent: string; instruction: string }
  ) =>
    request<{ content: string }>(`/api/projects/${projectId}/ai/edit-assist`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  aiEditAssistVerify: (
    projectId: string,
    data: { filePath: string; proposedContent: string; specPath?: string }
  ) =>
    request<import('@/types').AiEditAssistVerifyResponse>(`/api/projects/${projectId}/ai/edit-assist/verify`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  aiBootstrap: (projectId: string, data: { instruction: string; provider?: string }) =>
    request<import('@/types').AiBootstrapResponse>(`/api/projects/${projectId}/ai/bootstrap`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  getAiBootstrap: (projectId: string, bootstrapId: string) =>
    request<import('@/types').AiBootstrapResponse>(`/api/projects/${projectId}/ai/bootstrap/${bootstrapId}`),

  submitAiBootstrapCredentials: (
    projectId: string,
    bootstrapId: string,
    data: { loginId?: string; password?: string; loginPath?: string; skip?: boolean }
  ) =>
    request<import('@/types').AiBootstrapResponse>(
      `/api/projects/${projectId}/ai/bootstrap/${bootstrapId}/credentials`,
      {
        method: 'POST',
        body: JSON.stringify(data),
      }
    ),

  /** 첫 실행 브리핑의 버튼 동작. 본문은 렌더러가 만든 A2UI v1.0 action 메시지 그대로, 응답은 갱신된 상태 */
  sendAiBootstrapBriefingAction: (
    projectId: string,
    bootstrapId: string,
    message: import('@/components/a2ui/A2uiSurface').A2uiActionMessage
  ) =>
    request<import('@/types').AiBootstrapResponse>(
      `/api/projects/${projectId}/ai/bootstrap/${bootstrapId}/briefing/action`,
      {
        method: 'POST',
        body: JSON.stringify(message),
      }
    ),

  fetchAiBootstrapScreenshot: async (
    projectId: string,
    bootstrapId: string,
    file: string
  ): Promise<Blob> => {
    const auth = getStoredAuth();
    const headers = new Headers();
    if (auth?.token) {
      headers.set('Authorization', `Bearer ${auth.token}`);
    }
    const cleanFile = file.replace(/^screens\//, '');
    const res = await fetch(
      `/api/projects/${projectId}/ai/bootstrap/${bootstrapId}/screens/${encodeURIComponent(cleanFile)}`,
      { headers }
    );
    if (!res.ok) {
      throw new Error(`스크린샷 조회 실패 (${res.status})`);
    }
    return res.blob();
  },

  getScenarios: (projectId: string) =>
    request<ScenarioTree>(`/api/projects/${projectId}/scenarios`),

  updateScenarioUsage: (projectId: string, data: ScenarioUsageRequest) =>
    request<void>(`/api/projects/${projectId}/scenarios/usage`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  getExecutions: (projectId: string) =>
    request<Execution[]>(`/api/projects/${projectId}/executions`),

  plan: {
    get: (projectId: string) => request<import('@/types').PlanResponse>(`/api/projects/${projectId}/plan`),
    create: (projectId: string, data: import('@/types').PlanEntryInput) =>
      request<import('@/types').PlanItem>(`/api/projects/${projectId}/plan/entries`, {
        method: 'POST', body: JSON.stringify(data),
      }),
    bulkCreate: (projectId: string, entries: import('@/types').PlanEntryInput[]) =>
      request<{ created: number }>(`/api/projects/${projectId}/plan/entries/bulk`, {
        method: 'POST', body: JSON.stringify({ entries }),
      }),
    patchEntry: (projectId: string, planId: number, data: import('@/types').PlanEntryPatch) =>
      request<void>(`/api/projects/${projectId}/plan/entries/${planId}`, {
        method: 'PATCH', body: JSON.stringify(data),
      }),
    deleteEntry: (projectId: string, planId: number) =>
      request<void>(`/api/projects/${projectId}/plan/entries/${planId}`, { method: 'DELETE' }),
    link: (projectId: string, planId: number, { specPath, grep }: import('@/types').PlanLinkTarget) =>
      request<void>(`/api/projects/${projectId}/plan/entries/${planId}/link`, {
        method: 'PUT', body: JSON.stringify({ specPath, grep }),
      }),
    unlink: (projectId: string, planId: number) =>
      request<void>(`/api/projects/${projectId}/plan/entries/${planId}/link`, { method: 'DELETE' }),
    generate: (projectId: string, planId: number) =>
      request<import('@/types').AiJob>(`/api/projects/${projectId}/plan/entries/${planId}/generate`, { method: 'POST' }),
    bulkGenerate: (projectId: string, planIds: number[]) =>
      request<{ jobs: import('@/types').AiJob[] }>(`/api/projects/${projectId}/plan/entries/generate`, {
        method: 'POST', body: JSON.stringify({ planIds }),
      }),
    linkSuggestions: (projectId: string) =>
      request<{ suggestions: import('@/types').PlanLinkSuggestion[] }>(`/api/projects/${projectId}/plan/link-suggestions`, {
        method: 'POST',
      }),
    /** 한 행 저장. 계획 칸 3개는 항상 덮어쓴다(null = 비움). enabled 를 빼면 사용 여부는 그대로. */
    patch: (projectId: string, data: import('@/types').PlanItemPatch) =>
      request<void>(`/api/projects/${projectId}/plan/items`, { method: 'PATCH', body: JSON.stringify(data) }),
    reorder: (projectId: string, items: import('@/types').PlanItemKey[]) =>
      request<void>(`/api/projects/${projectId}/plan/order`, { method: 'PUT', body: JSON.stringify({ items }) }),
    setEnabled: (projectId: string, items: import('@/types').PlanItemKey[], enabled: boolean) =>
      request<void>(`/api/projects/${projectId}/plan/items/enabled`, {
        method: 'PATCH',
        body: JSON.stringify({ items, enabled }),
      }),
    /** 일자별 정기 실행 결과 (F-3). days 는 서버가 1~31 로 맞춘다 */
    daily: (projectId: string, days = 7) =>
      request<import('@/types').PlanDailyResponse>(`/api/projects/${projectId}/plan/daily?days=${days}`),
  },

  defects: {
    list: (projectId: string, filter: import('@/types').DefectFilter = {}) => {
      const q = new URLSearchParams(
        Object.entries(filter).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]),
      ).toString();
      return request<import('@/types').DefectResponse>(`/api/projects/${projectId}/defects${q ? `?${q}` : ''}`);
    },
    /** 고른 결함만 다시 실행하고 원래 실행에 잇는다. 빈 배열이면 미해결 결함 전부(실패만 다시 실행) (#82) */
    rerun: (projectId: string, items: import('@/types').PlanItemKey[]) =>
      request<Execution>(`/api/projects/${projectId}/defects/rerun`, { method: 'POST', body: JSON.stringify({ items }) }),
    /** 결함의 서버 분류와 가장 최근 제품 코드 수정안. 원격 저장소는 읽지 않아 폴링에 쓴다 */
    fixProposal: (projectId: string, key: import('@/types').PlanItemKey) =>
      request<import('@/types').AppFixView>(
        `/api/projects/${projectId}/defects/fix-proposals?${new URLSearchParams({ specPath: key.specPath, grep: key.grep })}`,
      ),
    /** 같은 실패 · 같은 기준 커밋이면 있는 수정안을 돌려주고, 없으면 분석을 시작한다 */
    requestFixProposal: (projectId: string, key: import('@/types').PlanItemKey, executionId: number) =>
      request<import('@/types').AppFixView>(`/api/projects/${projectId}/defects/fix-proposals`, {
        method: 'POST',
        body: JSON.stringify({ specPath: key.specPath, grep: key.grep, executionId }),
      }),
    briefPreferences: (projectId: string) =>
      request<AitBriefPreferences>(`/api/projects/${projectId}/defects/brief/preferences`),
    saveBriefPreferences: (projectId: string, options: AitBriefPreferences) =>
      request<AitBriefPreferences>(`/api/projects/${projectId}/defects/brief/preferences`, {
        method: 'POST',
        body: JSON.stringify(options),
      }),
    /** AIT Brief 카드와 결정 상태 (새로고침해도 서버가 기억한다) */
    brief: (projectId: string, key: import('@/types').PlanItemKey) =>
      request<AitBriefView>(
        `/api/projects/${projectId}/defects/brief?${new URLSearchParams({ specPath: key.specPath, grep: key.grep })}`,
      ),
    /** PM · 관리자: 근거 검토 요청. 같은 근거면 기존 카드 · 결정을 돌려준다 */
    analyzeBrief: (projectId: string, key: import('@/types').PlanItemKey) =>
      request<AitBriefView>(`/api/projects/${projectId}/defects/brief`, {
        method: 'POST',
        body: JSON.stringify({ specPath: key.specPath, grep: key.grep }),
      }),
    /** PM · 관리자: 승인 · 거절. 서버가 결정 직전에 권한 · 최신 결과를 다시 확인한다 */
    decideBrief: (projectId: string, key: import('@/types').PlanItemKey, requestId: string, decision: 'approve' | 'reject') =>
      request<AitBriefView>(`/api/projects/${projectId}/defects/brief/decision`, {
        method: 'POST',
        body: JSON.stringify({ specPath: key.specPath, grep: key.grep, requestId, decision }),
      }),
  },

  rounds: {
    list: (projectId: string) => request<import('@/types').TestRound[]>(`/api/projects/${projectId}/rounds`),
    get: (projectId: string, executionId: number) =>
      request<import('@/types').TestRoundDetail>(`/api/projects/${projectId}/rounds/${executionId}`),
  },

  cancelExecution: (executionId: number) =>
    request<Execution>(`/api/executions/${executionId}/cancel`, { method: 'POST' }),

  deleteExecution: (executionId: number) =>
    request<void>(`/api/executions/${executionId}`, { method: 'DELETE' }),

  resetExecutions: (projectId: string) =>
    request<void>(`/api/projects/${projectId}/executions`, { method: 'DELETE' }),

  runTests: (projectId: string, options?: RunTestOptions) =>
    request<Execution>(`/api/projects/${projectId}/executions`, {
      method: 'POST',
      body: JSON.stringify({
        grep: options?.grep ?? null,
        specPath: options?.specPath ?? null,
        specPaths: options?.specPaths ?? null,
        caseTitle: options?.caseTitle ?? null,
        sequential: options?.sequential ?? false,
        cases: options?.cases ?? null,
      }),
    }),

  /** specPath 를 주면 정확 일치로 돌린 실행(#149)도 함께 찾는다 */
  getCaseHistory: (projectId: string, grep: string, specPath?: string) =>
    request<Execution[]>(
      `/api/projects/${projectId}/executions/history?grep=${encodeURIComponent(grep)}${specPath ? `&specPath=${encodeURIComponent(specPath)}` : ''}`
    ),

  getExecutionLogs: (executionId: number, offset: number) =>
    request<ExecutionLogChunk>(`/api/executions/${executionId}/logs?offset=${offset}`),

  getExecutionDetail: (executionId: number) =>
    request<ExecutionDetail>(`/api/executions/${executionId}`),

  /** 케이스별 단계 기록 (#84) */
  getSteps: (projectId: string, executionId: number) =>
    request<import('@/types').StepsResponse>(`/api/projects/${projectId}/executions/${executionId}/steps`),

  artifactUrl: (executionId: number, path: string) =>
    `/api/executions/${executionId}/artifact?path=${encodeURIComponent(path)}`,

  fetchArtifactBlob: async (executionId: number, path: string): Promise<Blob> => {
    const auth = getStoredAuth();
    const headers = new Headers();
    if (auth?.token) {
      headers.set('Authorization', `Bearer ${auth.token}`);
    }
    const res = await fetch(
      `/api/executions/${executionId}/artifact?path=${encodeURIComponent(path)}`,
      { headers }
    );
    if (!res.ok) {
      throw new Error(`아티팩트 조회 실패 (${res.status})`);
    }
    return res.blob();
  },

  ai: {
    analyzeExecution: (data: AiAnalysisRequest) =>
      request<AiAnalysisResponse>('/api/ai/analyze', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    chat: (data: AiChatRequest) =>
      request<import('@/types').AiChatResponse>('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    generateTemplate: (data: import('@/types').AiTemplateRequest) =>
      request<import('@/types').AiTemplateResponse>('/api/ai/templates/generate', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
  },

  chat: {
    createSession: (arg?: string | { projectId?: string }) => {
      const projectId = typeof arg === 'string' ? arg : arg?.projectId;
      return request<ChatSession>('/api/ai/chat/sessions', {
        method: 'POST',
        body: JSON.stringify(projectId ? { projectId } : {}),
      });
    },
    listSessions: (projectId?: string) =>
      request<ChatSession[]>(
        projectId
          ? `/api/ai/chat/sessions?projectId=${encodeURIComponent(projectId)}`
          : '/api/ai/chat/sessions'
      ),
    getSession: (id: number) =>
      request<{ session: ChatSession; messages: ChatMessage[] }>(`/api/ai/chat/sessions/${id}`),
    deleteSession: (id: number) =>
      request<void>(`/api/ai/chat/sessions/${id}`, { method: 'DELETE' }),
    respondPermission: (sessionId: number, requestId: string, decision: PermissionDecision) =>
      request<void>(
        `/api/ai/chat/sessions/${sessionId}/permissions/${encodeURIComponent(requestId)}`,
        {
          method: 'POST',
          body: JSON.stringify({ decision }),
        }
      ),
    cancel: (sessionId: number) =>
      request<void>(`/api/ai/chat/sessions/${sessionId}/cancel`, { method: 'POST' }),
    streamMessage: async (
      sessionId: number,
      payload: { content: string; userLevel?: UserLevel; uiAction?: ChatUiAction },
      onEvent: (event: ChatStreamEvent) => void,
      signal?: AbortSignal
    ): Promise<void> => {
      const auth = getStoredAuth();
      const headers = new Headers({
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      });
      if (auth?.token) {
        headers.set('Authorization', `Bearer ${auth.token}`);
      }
      const res = await fetch(`/api/ai/chat/sessions/${sessionId}/messages`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        credentials: 'omit',
        signal,
      });

      if (res.status === 401) {
        clearStoredAuth();
        window.location.href = '/login';
        throw new Error('Unauthorized');
      }

      if (!res.ok) {
        // 400 은 스트림 시작 전 거절(질문 화면 답 검사 등)이라 화면을 되돌릴 수 있게 status 를 남긴다.
        throw await toApiError(res);
      }

      if (!res.body) {
        throw new Error('스트림 응답 본문이 없습니다.');
      }

      await readSseStream(
        res.body,
        (raw) => {
          const ev = parseChatStreamEvent(raw);
          if (ev) onEvent(ev);
        },
        signal
      );
    },
  },

  admin: {
    getAiProviderSettings: () =>
      request<import('@/types').AiProviderSettingsResponse>('/api/admin/ai-provider-settings'),
    updateAiProviderSettings: (data: import('@/types').AiProviderSettingsRequest) =>
      request<import('@/types').AiProviderSettingsResponse>('/api/admin/ai-provider-settings', {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
    getSlackSettings: () =>
      request<import('@/types').SlackSettingsResponse>('/api/admin/slack-settings'),
    updateSlackSettings: (data: import('@/types').SlackSettingsRequest) =>
      request<import('@/types').SlackSettingsResponse>('/api/admin/slack-settings', {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
    testSlackNotification: () =>
      request<void>('/api/admin/slack-settings/test', { method: 'POST' }),
  },

  aiJobs: {
    create: (projectId: string, data: import('@/types').CreateAiJobRequest) =>
      request<import('@/types').AiJob>(`/api/projects/${projectId}/ai-jobs`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    createTemplateGenerate: (
      projectId: string,
      data: { targetSpecPath: string; instruction: string; routeKeys?: string[] }
    ) =>
      request<import('@/types').AiJob>(`/api/projects/${projectId}/ai-jobs/template-generate`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    listByProject: (projectId: string) =>
      request<import('@/types').AiJob[]>(`/api/projects/${projectId}/ai-jobs`),
    /** 작업 한 건의 현재 상태. 채팅 패널의 작업 카드가 이걸 주기적으로 읽는다. */
    get: (id: number) => request<import('@/types').AiJob>(`/api/ai-jobs/${id}`),
    needsReview: () => request<import('@/types').AiJob[]>('/api/ai-jobs/needs-review'),
    diff: (id: number) => request<import('@/types').AiJobFileDiff[]>(`/api/ai-jobs/${id}/diff`),
    approve: (id: number) =>
      request<import('@/types').AiJob>(`/api/ai-jobs/${id}/approve`, { method: 'POST' }),
    reject: (id: number) =>
      request<import('@/types').AiJob>(`/api/ai-jobs/${id}/reject`, { method: 'POST' }),
    /** 수정 제안(PROPOSED)을 진행해 AI 수정을 시작한다 */
    proceed: (id: number) =>
      request<import('@/types').AiJob>(`/api/ai-jobs/${id}/proceed`, { method: 'POST' }),
    dismiss: (id: number) =>
      request<import('@/types').AiJob>(`/api/ai-jobs/${id}/dismiss`, { method: 'POST' }),
  },

  /** 코드 자동 수정 사용권. 팀원은 본인 요청, 목록 · 부여 · 거절 · 회수는 PM · 관리자 (서버가 역할을 다시 확인) */
  codeAutoFix: {
    me: (projectId: string) => request<import('@/types').CodeAutoFixMine>(`/api/projects/${projectId}/code-auto-fix/me`),
    request: (projectId: string, note: string) =>
      request<import('@/types').CodeAutoFixRequest>(`/api/projects/${projectId}/code-auto-fix/requests`, {
        method: 'POST',
        body: JSON.stringify({ note }),
      }),
    list: (projectId: string) =>
      request<import('@/types').CodeAutoFixRequest[]>(`/api/projects/${projectId}/code-auto-fix/requests`),
    grant: (projectId: string, id: number, scopes: import('@/types').CodeAutoFixScope[]) =>
      request<import('@/types').CodeAutoFixRequest>(`/api/projects/${projectId}/code-auto-fix/requests/${id}/grant`, {
        method: 'POST',
        body: JSON.stringify({ scopes }),
      }),
    reject: (projectId: string, id: number) =>
      request<import('@/types').CodeAutoFixRequest>(`/api/projects/${projectId}/code-auto-fix/requests/${id}/reject`, { method: 'POST' }),
    revoke: (projectId: string, id: number) =>
      request<import('@/types').CodeAutoFixRequest>(`/api/projects/${projectId}/code-auto-fix/requests/${id}/revoke`, { method: 'POST' }),
  },

  /** 실패 묶음 · 원인 · 과거 수정 (학습 루프 E-04 · E-05) */
  failures: {
    clusters: (projectId: string, executionId: number) =>
      request<import('@/types').FailureCluster[]>(`/api/projects/${projectId}/executions/${executionId}/failure-clusters`),
  },

  /** 학습 루프 (LangGraph, compose 프로필 ai). 꺼져 있으면 available=false */
  aiLoop: {
    status: () => request<{ available: boolean }>('/api/ai-loop/status'),
    start: (projectId: string, executionId: number) =>
      request<import('@/types').AiJob>(`/api/projects/${projectId}/executions/${executionId}/ai-loop`, { method: 'POST' }),
  },

  schedules: {
    listByProject: (projectId: string) =>
      request<import('@/types').ExecutionSchedule[]>(`/api/projects/${projectId}/schedules`),
    create: (projectId: string, data: import('@/types').ExecutionScheduleRequest) =>
      request<import('@/types').ExecutionSchedule>(`/api/projects/${projectId}/schedules`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    update: (projectId: string, id: number, data: import('@/types').ExecutionScheduleRequest) =>
      request<import('@/types').ExecutionSchedule>(`/api/projects/${projectId}/schedules/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      }),
    remove: (projectId: string, id: number) =>
      request<void>(`/api/projects/${projectId}/schedules/${id}`, { method: 'DELETE' }),
  },

  /** 클릭으로 테스트 만들기(녹화). 계약: docs/design/recorder-contract.md */
  recorder: {
    start: (projectId: string, body: RecorderStartRequest) =>
      request<RecorderState>(`/api/projects/${projectId}/recorder/sessions`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    get: (projectId: string, sid: string) =>
      request<RecorderState>(`/api/projects/${projectId}/recorder/sessions/${sid}`),
    /** 현재 화면(image/jpeg). 이미지 태그에는 헤더를 못 실어서 blob 으로 받아 쓴다. */
    screenshot: async (projectId: string, sid: string): Promise<Blob> => {
      const auth = getStoredAuth();
      const headers = new Headers();
      if (auth?.token) headers.set('Authorization', `Bearer ${auth.token}`);
      const res = await fetch(`/api/projects/${projectId}/recorder/sessions/${sid}/screenshot`, {
        headers,
        credentials: 'omit',
      });
      if (!res.ok) throw await toApiError(res, `화면 조회 실패 (${res.status})`);
      return res.blob();
    },
    act: (projectId: string, sid: string, action: RecorderAction) =>
      request<RecorderState>(`/api/projects/${projectId}/recorder/sessions/${sid}/actions`, {
        method: 'POST',
        body: JSON.stringify(action),
      }),
    putSteps: (projectId: string, sid: string, steps: RecordedStep[]) =>
      request<RecorderState>(`/api/projects/${projectId}/recorder/sessions/${sid}/steps`, {
        method: 'PUT',
        body: JSON.stringify({ steps }),
      }),
    code: (projectId: string, sid: string, title?: string) =>
      request<RecorderCode>(
        `/api/projects/${projectId}/recorder/sessions/${sid}/code${title ? `?title=${encodeURIComponent(title)}` : ''}`
      ),
    /** 같은 경로의 파일이 있으면 409(ApiError.status). */
    save: (projectId: string, sid: string, body: { specPath: string; title?: string }) =>
      request<{ specPath: string }>(`/api/projects/${projectId}/recorder/sessions/${sid}/save`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    close: (projectId: string, sid: string) =>
      request<void>(`/api/projects/${projectId}/recorder/sessions/${sid}`, { method: 'DELETE' }),
    /**
     * 페이지를 떠나는 중에 세션을 끝낸다. 화면이 닫혀도 요청이 끝까지 가도록 keepalive 로 보내고,
     * 응답은 기다리지 않는다. (실패해도 서버가 10분 뒤 스스로 멈춘다)
     */
    closeOnLeave: (projectId: string, sid: string) => {
      const auth = getStoredAuth();
      const headers = new Headers();
      if (auth?.token) headers.set('Authorization', `Bearer ${auth.token}`);
      void fetch(`/api/projects/${projectId}/recorder/sessions/${sid}`, {
        method: 'DELETE',
        headers,
        credentials: 'omit',
        keepalive: true,
      }).catch(() => undefined);
    },
  },

  testSuites: {
    listByProject: (projectId: string) =>
      request<import('@/types').TestSuite[]>(`/api/projects/${projectId}/test-suites`),
    create: (projectId: string, data: import('@/types').TestSuiteRequest) =>
      request<import('@/types').TestSuite>(`/api/projects/${projectId}/test-suites`, {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    remove: (projectId: string, id: number) =>
      request<void>(`/api/projects/${projectId}/test-suites/${id}`, { method: 'DELETE' }),
  },
};

/** 녹화 화면이 쓰는 호출 묶음. 개발용 가짜 응답(recorderMock)도 같은 모양을 맞춘다. */
export type RecorderApi = typeof api.recorder;
