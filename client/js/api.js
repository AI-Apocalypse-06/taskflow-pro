class ApiClient {
  constructor(config) {
    this.baseUrl = config.API_BASE_URL;
    this.tokenKey = config.TOKEN_KEY;
    this.useMockFallback = config.USE_LOCAL_MOCK_FALLBACK;
    this.demoMode = localStorage.getItem(window.APP_CONFIG.DEMO_KEY) === "true";
    localStorage.removeItem(this.tokenKey);
  }

  setDemoMode(enabled) {
    this.demoMode = enabled;
    if (enabled) localStorage.setItem(window.APP_CONFIG.DEMO_KEY, "true");
    else localStorage.removeItem(window.APP_CONFIG.DEMO_KEY);
  }

  getToken() { return sessionStorage.getItem(this.tokenKey); }
  setToken(token) { sessionStorage.setItem(this.tokenKey, token); }
  clearSession() {
    sessionStorage.removeItem(this.tokenKey);
    localStorage.removeItem(this.tokenKey);
    localStorage.removeItem(window.APP_CONFIG.USER_KEY);
  }

  async request(endpoint, options = {}) {
    if (this.demoMode) return this.mockHandler(endpoint, options);
    const url = `${this.baseUrl}${endpoint}`;
    let token = this.getToken();
    const firebaseUser = window.firebaseAuth?.currentUser;
    if (firebaseUser) {
      token = await firebaseUser.getIdToken();
      this.setToken(token);
    }
    const headers = {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {})
    };

    try {
      const response = await fetch(url, { ...options, headers });
      const data = await response.json().catch(() => ({}));
      const isAuthRequest = endpoint.startsWith("/auth/");

      if (response.status === 401 && !isAuthRequest) {
        this.clearSession();
        window.dispatchEvent(new CustomEvent("auth:unauthorized"));
        throw new Error("Session expired. Please sign in again.");
      }
      if (!response.ok) {
        throw new Error(data.message || `Request failed (${response.status})`);
      }
      return data;
    } catch (error) {
      if (this.useMockFallback && error.name === "TypeError") {
        return this.mockHandler(endpoint, options);
      }
      throw error;
    }
  }

  mockHandler(endpoint, options) {
    const method = (options.method || "GET").toUpperCase();
    const body = options.body ? JSON.parse(options.body) : {};
    const storageKey = window.APP_CONFIG.MOCK_TASKS_KEY;

    const getStoredTasks = () => {
      const raw = localStorage.getItem(storageKey);
      if (raw) return JSON.parse(raw);
      const seed = [
        { id: "t-1", title: "Design PostgreSQL schema", description: "Define users, projects, and tasks tables.", status: "todo", priority: "high", dueDate: new Date(Date.now() + 86400000 * 2).toISOString().split("T")[0] },
        { id: "t-2", title: "Build Bootstrap 5 Kanban UI", description: "Responsive board with modals and drag-and-drop.", status: "in_progress", priority: "medium", dueDate: new Date(Date.now() + 86400000).toISOString().split("T")[0] },
        { id: "t-3", title: "Configure project directory structure", description: "Separate client and server modules cleanly.", status: "done", priority: "low", dueDate: new Date().toISOString().split("T")[0] }
      ];
      localStorage.setItem(storageKey, JSON.stringify(seed));
      return seed;
    };

    const getStoredMembers = () => {
      const key = "taskflow_mock_project_members";
      return JSON.parse(localStorage.getItem(key) || "null") || [
        { id: "demo", name: "Demo User", email: "demo@taskflow.pro", role: "owner" }
      ];
    };
    const saveStoredMembers = (members) => {
      localStorage.setItem("taskflow_mock_project_members", JSON.stringify(members));
    };
    const createTask = () => {
      const tasks = getStoredTasks();
      const assignedId = body.assignee_id || null;
      const members = getStoredMembers();
      const assignee = members.find((member) => String(member.id) === String(assignedId));
      const task = {
        id: "t-" + Date.now(),
        title: body.title,
        description: body.description || "",
        status: body.status || "todo",
        priority: body.priority || "medium",
        dueDate: body.due_date || body.dueDate || "",
        assignee_id: assignedId,
        assignee_name: assignee?.name || null
      };
      tasks.unshift(task);
      localStorage.setItem(storageKey, JSON.stringify(tasks));
      addActivity(task.id, "created", `Created “${task.title}”`);
      return task;
    };
    const addActivity = (taskId, action, details) => {
      const activity = JSON.parse(localStorage.getItem("taskflow_mock_activity") || "[]");
      activity.unshift({ id: Date.now(), task_id: taskId, action, details, actor_name: "Demo User", created_at: new Date().toISOString() });
      localStorage.setItem("taskflow_mock_activity", JSON.stringify(activity));
    };

    if (endpoint === "/users/me" && method === "GET") {
      return Promise.resolve(JSON.parse(localStorage.getItem(window.APP_CONFIG.USER_KEY) || "null") || {
        id: "demo", name: "Demo User", email: "demo@taskflow.pro"
      });
    }
    if (endpoint === "/users/me" && method === "PUT") {
      const user = JSON.parse(localStorage.getItem(window.APP_CONFIG.USER_KEY) || "null") || { id: "demo" };
      const updated = { ...user, name: body.name, email: body.email };
      localStorage.setItem(window.APP_CONFIG.USER_KEY, JSON.stringify(updated));
      return Promise.resolve(updated);
    }
    if (endpoint === "/projects" && method === "GET") {
      const name = localStorage.getItem("taskflow_mock_project_name") || "Demo Project";
      return Promise.resolve([{ id: "demo-project", name, role: "owner", task_count: getStoredTasks().length }]);
    }
    if (endpoint === "/projects" && method === "POST") {
      const name = String(body.name || "New Project").trim();
      localStorage.setItem("taskflow_mock_project_name", name);
      return Promise.resolve({ id: "demo-project", name, role: "owner", task_count: 0 });
    }
    if (/^\/projects\/[^/]+\/invite-code$/.test(endpoint) && method === "GET") {
      return Promise.resolve(JSON.parse(localStorage.getItem("taskflow_mock_invite") || "null"));
    }
    if (/^\/projects\/[^/]+\/invite-code$/.test(endpoint) && method === "POST") {
      const invite = {
        code: "DEMO" + Math.random().toString(36).slice(2, 18).toUpperCase(),
        role: body.role || "editor",
        expiresAt: new Date(Date.now() + 7 * 86400000).toISOString()
      };
      localStorage.setItem("taskflow_mock_invite", JSON.stringify({ role: invite.role, expires_at: invite.expiresAt }));
      return Promise.resolve(invite);
    }
    if (/^\/projects\/[^/]+\/invite-code$/.test(endpoint) && method === "DELETE") {
      localStorage.removeItem("taskflow_mock_invite");
      return Promise.resolve({ revoked: true });
    }
    if (/^\/projects\/[^/]+$/.test(endpoint) && method === "PUT") {
      const name = String(body.name || "").trim();
      if (!name || name.length > 120) return Promise.reject(new Error("Project name must be 1–120 characters."));
      localStorage.setItem("taskflow_mock_project_name", name);
      return Promise.resolve({ id: "demo-project", name, role: "owner" });
    }
    if (/^\/projects\/[^/]+\/tasks$/.test(endpoint) && method === "GET") return Promise.resolve(getStoredTasks());
    if (/^\/projects\/[^/]+\/tasks$/.test(endpoint) && method === "POST") return Promise.resolve(createTask());
    if (/^\/tasks\/[^/]+\/comments$/.test(endpoint) && method === "GET") {
      const taskId = endpoint.split("/")[2];
      return Promise.resolve(JSON.parse(localStorage.getItem(`taskflow_mock_comments_${taskId}`) || "[]"));
    }
    if (/^\/tasks\/[^/]+\/comments$/.test(endpoint) && method === "POST") {
      const taskId = endpoint.split("/")[2];
      const key = `taskflow_mock_comments_${taskId}`;
      const comments = JSON.parse(localStorage.getItem(key) || "[]");
      const comment = { id: Date.now(), body: body.body, author_name: "Demo User", created_at: new Date().toISOString() };
      comments.push(comment);
      localStorage.setItem(key, JSON.stringify(comments));
      addActivity(taskId, "commented", "Added a comment");
      return Promise.resolve(comment);
    }
    if (/^\/tasks\/[^/]+\/activity$/.test(endpoint) && method === "GET") {
      const taskId = endpoint.split("/")[2];
      return Promise.resolve(JSON.parse(localStorage.getItem("taskflow_mock_activity") || "[]").filter((entry) => String(entry.task_id) === taskId));
    }
    if (/^\/projects\/[^/]+\/members$/.test(endpoint) && method === "GET") {
      return Promise.resolve({ projectId: "demo-project", role: "owner", members: getStoredMembers() });
    }
    if (/^\/projects\/[^/]+\/members$/.test(endpoint) && method === "POST") {
      const members = getStoredMembers();
      const email = String(body.email || "").trim().toLowerCase();
      if (members.some((member) => member.email === email)) {
        return Promise.reject(new Error("This person is already on the project."));
      }
      const member = {
        id: "demo-member-" + Date.now(),
        name: email.split("@")[0],
        email,
        role: body.role || "editor"
      };
      members.push(member);
      saveStoredMembers(members);
      return Promise.resolve(member);
    }
    if (/^\/projects\/[^/]+\/members\/[^/]+$/.test(endpoint) && method === "PUT") {
      const userId = endpoint.split("/").pop();
      const members = getStoredMembers().map((member) =>
        String(member.id) === userId ? { ...member, role: body.role } : member
      );
      saveStoredMembers(members);
      return Promise.resolve({ id: userId, role: body.role });
    }
    if (/^\/projects\/[^/]+\/members\/[^/]+$/.test(endpoint) && method === "DELETE") {
      const userId = endpoint.split("/").pop();
      saveStoredMembers(getStoredMembers().filter((member) => String(member.id) !== userId));
      return Promise.resolve({ removed: true, userId });
    }
    if (endpoint === "/tasks" && method === "GET") return Promise.resolve(getStoredTasks());
    if (endpoint === "/tasks" && method === "POST") {
      return Promise.resolve(createTask());
    }
    if (endpoint.startsWith("/tasks/") && method === "PUT") {
      const id = endpoint.split("/tasks/")[1];
      const tasks = getStoredTasks();
      const idx = tasks.findIndex((t) => t.id === id);
      if (idx !== -1) {
        tasks[idx] = { ...tasks[idx], ...body };
        if (Object.hasOwn(body, "assignee_id")) {
          const member = getStoredMembers().find((item) => String(item.id) === String(body.assignee_id));
          tasks[idx].assignee_name = member?.name || null;
        }
        localStorage.setItem(storageKey, JSON.stringify(tasks));
        addActivity(id, "updated", "Updated task details");
        return Promise.resolve(tasks[idx]);
      }
    }
    if (endpoint.startsWith("/tasks/") && method === "DELETE") {
      const id = endpoint.split("/tasks/")[1];
      const tasks = getStoredTasks().filter((t) => t.id !== id);
      localStorage.setItem(storageKey, JSON.stringify(tasks));
      addActivity(id, "deleted", "Deleted task");
      return Promise.resolve({ deleted: true });
    }
    return Promise.resolve({});
  }

  get(endpoint) { return this.request(endpoint, { method: "GET" }); }
  post(endpoint, body) { return this.request(endpoint, { method: "POST", body: JSON.stringify(body) }); }
  put(endpoint, body) { return this.request(endpoint, { method: "PUT", body: JSON.stringify(body) }); }
  delete(endpoint) { return this.request(endpoint, { method: "DELETE" }); }
}

window.api = new ApiClient(window.APP_CONFIG);
