document.addEventListener("DOMContentLoaded", () => {
  const state = {
    user: JSON.parse(localStorage.getItem(window.APP_CONFIG.USER_KEY) || "null"),
    projects: [],
    currentProjectId: null,
    projectRole: null,
    projectMembers: [],
    tasks: [],
    taskLoadError: null,
    searchQuery: "",
    priorityFilter: "all",
    draggedTaskId: null,
    dropTaskId: null,
    workspaceHubOpen: false
  };

  const authView = document.getElementById("auth-view");
  const dashboardView = document.getElementById("dashboard-view");
  const authAlert = document.getElementById("auth-alert");
  const userDisplay = document.getElementById("user-display");
  const envBadge = document.getElementById("env-badge");
  const taskSummaryText = document.getElementById("task-summary-text");
  const taskLoadErrorEl = document.getElementById("task-load-error");
  const boardTitle = document.getElementById("board-title");
  const boardContent = document.getElementById("board-content");
  const profileView = document.getElementById("profile-view");
  const workspaceStartView = document.getElementById("workspace-start-view");
  const profileBtn = document.getElementById("profile-btn");
  const projectsHubBtn = document.getElementById("projects-hub-btn");
  const profileForm = document.getElementById("profile-form");
  const createProjectForm = document.getElementById("create-project-form");
  const joinProjectForm = document.getElementById("join-project-form");

  const loginForm = document.getElementById("login-form");
  const registerForm = document.getElementById("register-form");
  const demoLoginBtn = document.getElementById("demo-login-btn");
  const logoutBtn = document.getElementById("logout-btn");

  const searchInput = document.getElementById("search-input");
  const priorityFilter = document.getElementById("priority-filter");
  const openCreateModalBtn = document.getElementById("open-create-modal-btn");
  const remindersBtn = document.getElementById("enable-reminders-btn");
  const projectSelectToggle = document.getElementById("project-select-toggle");
  const projectSelectLabel = document.getElementById("project-select-label");
  const projectSelectMenu = document.getElementById("project-select-menu");
  const manageProjectBtn = document.getElementById("manage-project-btn");
  const renameProjectBtn = document.getElementById("rename-project-btn");
  const renameProjectModal = new bootstrap.Modal(document.getElementById("renameProjectModal"));
  const renameProjectForm = document.getElementById("rename-project-form");
  const projectMembersModal = new bootstrap.Modal(document.getElementById("projectMembersModal"));
  const addMemberForm = document.getElementById("add-member-form");
  const membersAlert = document.getElementById("members-alert");
  const projectMembersList = document.getElementById("project-members-list");
  const inviteCodePanel = document.getElementById("invite-code-panel");
  const createInviteForm = document.getElementById("create-invite-form");

  const taskModalEl = document.getElementById("taskModal");
  const taskModal = new bootstrap.Modal(taskModalEl);
  const taskDetailsModalEl = document.getElementById("taskDetailsModal");
  const taskDetailsModal = new bootstrap.Modal(taskDetailsModalEl);
  const taskCommentForm = document.getElementById("task-comment-form");
  let activeDetailTask = null;
  const forgotPasswordModal = new bootstrap.Modal(document.getElementById("forgotPasswordModal"));
  const resetPasswordModal = new bootstrap.Modal(document.getElementById("resetPasswordModal"));
  const forgotPasswordForm = document.getElementById("forgot-password-form");
  const resetPasswordForm = document.getElementById("reset-password-form");
  let passwordResetCode = null;
  let syncingFirebaseUid = null;
  let firebaseSyncPromise = null;
  const taskForm = document.getElementById("task-form");
  const taskModalTitle = document.getElementById("taskModalTitle");

  function init() {
    envBadge.textContent = window.APP_CONFIG.ENV === "development" ? "Local / Dev" : "Production";
    // Demo mode stores data only in this browser; never offer it on the live site.
    const demoAllowed = window.APP_CONFIG.ENV === "development";
    document.getElementById("demo-login-wrapper").classList.toggle("d-none", !demoAllowed);
    if (!demoAllowed && window.api.demoMode) window.api.setDemoMode(false);
    bindEvents();
    updateRemindersButton();
    window.setInterval(refreshCollaboration, 10000);
    const params = new URLSearchParams(window.location.search);
    if (params.get("mode") === "resetPassword") {
      passwordResetCode = params.get("oobCode");
      if (passwordResetCode) resetPasswordModal.show();
    }
    window.firebaseAuth.onAuthStateChanged((firebaseUser) => {
      if (window.api.demoMode) return;
      if (!firebaseUser) {
        window.api.clearSession();
        state.user = null;
        showAuth();
        return;
      }
      syncFirebaseUser(firebaseUser).catch((err) => {
        showAuth();
        showAuthError(err.message || "Couldn't finish signing in.");
      });
    });
  }

  function showAuth() { authView.classList.remove("d-none"); dashboardView.classList.add("d-none"); }
  async function showDashboard() {
    state.workspaceHubOpen = false;
    authView.classList.add("d-none");
    dashboardView.classList.remove("d-none");
    boardContent.classList.remove("d-none");
    workspaceStartView.classList.add("d-none");
    profileView.classList.add("d-none");
    userDisplay.textContent = state.user?.name || state.user?.email || "User";
    await loadProjects();
  }

  async function openProfile() {
    state.workspaceHubOpen = false;
    boardContent.classList.add("d-none");
    workspaceStartView.classList.add("d-none");
    profileView.classList.remove("d-none");
    const alert = document.getElementById("profile-alert");
    alert.classList.add("d-none");
    try {
      const [profile, projects] = await Promise.all([
        window.api.get("/users/me"),
        window.api.get("/projects")
      ]);
      state.user = profile;
      state.projects = projects;
      localStorage.setItem(window.APP_CONFIG.USER_KEY, JSON.stringify(profile));
      userDisplay.textContent = profile.name || profile.email;
      document.getElementById("profile-name").value = profile.name || "";
      document.getElementById("profile-email").value = profile.email || "";
      document.getElementById("profile-current-password").value = "";
      document.getElementById("profile-new-password").value = "";
      const isGoogleAccount = window.firebaseAuth.currentUser?.providerData
        .some((item) => item.providerId === "google.com");
      document.getElementById("profile-password-section").classList.toggle("d-none", isGoogleAccount);
      document.getElementById("google-password-note").classList.toggle("d-none", !isGoogleAccount);
      document.getElementById("profile-project-count").textContent = projects.length;
      const list = document.getElementById("profile-project-list");
      list.replaceChildren();
      projects.forEach((project) => {
        const row = document.createElement("div");
        row.className = "list-group-item px-0 d-flex justify-content-between align-items-center gap-2";
        const name = document.createElement("span");
        name.className = "text-truncate fw-medium";
        name.textContent = project.name;
        const role = document.createElement("span");
        role.className = `badge rounded-pill ${projectRoleBadgeClass(project.role)}`;
        role.textContent = projectRoleLabel(project.role);
        row.append(name, role);
        list.appendChild(row);
      });
    } catch (err) {
      alert.textContent = err.message || "Couldn't load your profile.";
      alert.className = "alert alert-danger py-2";
    }
  }

  async function handleSaveProfile(e) {
    e.preventDefault();
    const alert = document.getElementById("profile-alert");
    alert.classList.add("d-none");
    if (!profileForm.checkValidity()) {
      profileForm.classList.add("was-validated");
      return;
    }
    const currentPassword = document.getElementById("profile-current-password").value;
    const newPassword = document.getElementById("profile-new-password").value;
    if (Boolean(currentPassword) !== Boolean(newPassword)) {
      alert.textContent = "Enter both password fields to change your password.";
      alert.className = "alert alert-warning py-2";
      return;
    }
    const firebaseUser = window.firebaseAuth.currentUser;
    if (!firebaseUser) {
      alert.textContent = "Please sign in again before changing your profile.";
      alert.className = "alert alert-warning py-2";
      return;
    }
    const name = document.getElementById("profile-name").value.trim();
    const email = document.getElementById("profile-email").value.trim().toLowerCase();
    try {
      const needsRecentLogin = newPassword || email !== firebaseUser.email.toLowerCase();
      if (needsRecentLogin) {
        const isGoogleAccount = firebaseUser.providerData.some((item) => item.providerId === "google.com");
        if (isGoogleAccount) {
          await firebaseUser.reauthenticateWithPopup(new firebase.auth.GoogleAuthProvider());
        } else if (currentPassword) {
          const credential = firebase.auth.EmailAuthProvider.credential(firebaseUser.email, currentPassword);
          await firebaseUser.reauthenticateWithCredential(credential);
        } else {
          alert.textContent = "Enter your current password to change your email or password.";
          alert.className = "alert alert-warning py-2";
          return;
        }
      }
      if (email !== firebaseUser.email.toLowerCase()) await firebaseUser.updateEmail(email);
      if (newPassword) await firebaseUser.updatePassword(newPassword);
      if (name !== firebaseUser.displayName) await firebaseUser.updateProfile({ displayName: name });
      const token = await firebaseUser.getIdToken(true);
      window.api.setToken(token);
      const updated = await window.api.put("/users/me", { name, email });
      state.user = updated;
      localStorage.setItem(window.APP_CONFIG.USER_KEY, JSON.stringify(updated));
      userDisplay.textContent = updated.name || updated.email;
      document.getElementById("profile-current-password").value = "";
      document.getElementById("profile-new-password").value = "";
      profileForm.classList.remove("was-validated");
      alert.textContent = "Your profile was updated.";
      alert.className = "alert alert-success py-2";
    } catch (err) {
      alert.textContent = friendlyFirebaseError(err);
      alert.className = "alert alert-danger py-2";
    }
  }

  async function handleForgotPassword(e) {
    e.preventDefault();
    const alert = document.getElementById("forgot-password-alert");
    const email = document.getElementById("reset-request-email").value.trim();
    try {
      await window.api.post("/auth/password-reset/prepare", { email });
      await window.firebaseAuth.sendPasswordResetEmail(email);
      alert.textContent = "If an account exists for that email, a reset link will be sent.";
      alert.className = "alert alert-success py-2 small";
    } catch (err) {
      alert.textContent = friendlyFirebaseError(err) || "Couldn't send a reset link.";
      alert.className = "alert alert-danger py-2 small";
    }
  }

  async function handleResetPassword(e) {
    e.preventDefault();
    const alert = document.getElementById("reset-password-alert");
    const password = document.getElementById("reset-new-password").value;
    const confirmation = document.getElementById("reset-confirm-password").value;
    if (!passwordResetCode) {
      alert.textContent = "This reset link is missing or expired. Request another one.";
      alert.className = "alert alert-danger py-2 small";
      return;
    }
    if (password !== confirmation) {
      alert.textContent = "The passwords do not match.";
      alert.className = "alert alert-danger py-2 small";
      return;
    }
    if (!resetPasswordForm.checkValidity()) {
      resetPasswordForm.classList.add("was-validated");
      return;
    }
    try {
      await window.firebaseAuth.confirmPasswordReset(passwordResetCode, password);
      passwordResetCode = null;
      window.history.replaceState({}, document.title, window.location.pathname);
      resetPasswordForm.reset();
      resetPasswordForm.classList.remove("was-validated");
      resetPasswordModal.hide();
      bootstrap.Tab.getOrCreateInstance(document.getElementById("login-tab")).show();
      showAuthError("Password reset. You can now sign in with your new password.");
    } catch (err) {
      alert.textContent = friendlyFirebaseError(err) || "This reset link is invalid or expired.";
      alert.className = "alert alert-danger py-2 small";
    }
  }
  function showAuthError(message) { authAlert.textContent = message; authAlert.classList.remove("d-none"); }
  function clearAuthError() { authAlert.classList.add("d-none"); authAlert.textContent = ""; }

  async function handleLogin(e) {
    e.preventDefault(); clearAuthError();
    if (!loginForm.checkValidity()) { loginForm.classList.add("was-validated"); return; }
    const email = document.getElementById("login-email").value.trim();
    const password = document.getElementById("login-password").value;
    try {
      let credential;
      try {
        credential = await window.firebaseAuth.signInWithEmailAndPassword(email, password);
      } catch (firebaseError) {
        if (!["auth/user-not-found", "auth/invalid-credential", "auth/invalid-login-credentials"].includes(firebaseError.code)) {
          throw firebaseError;
        }
        await window.api.post("/auth/legacy-login", { email, password });
        credential = await window.firebaseAuth.signInWithEmailAndPassword(email, password);
      }
      await syncFirebaseUser(credential.user);
    } catch (err) { showAuthError(friendlyFirebaseError(err)); }
  }

  async function handleRegister(e) {
    e.preventDefault(); clearAuthError();
    if (!registerForm.checkValidity()) { registerForm.classList.add("was-validated"); return; }
    const name = document.getElementById("reg-name").value.trim();
    const email = document.getElementById("reg-email").value.trim();
    const password = document.getElementById("reg-password").value;
    try {
      const credential = await window.firebaseAuth.createUserWithEmailAndPassword(email, password);
      await credential.user.updateProfile({ displayName: name });
      await syncFirebaseUser(credential.user, name);
    } catch (err) { showAuthError(friendlyFirebaseError(err)); }
  }

  async function handleGoogleSignIn() {
    clearAuthError();
    try {
      const provider = new window.firebase.auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      const credential = await window.firebaseAuth.signInWithPopup(provider);
      await syncFirebaseUser(credential.user);
    } catch (err) { showAuthError(friendlyFirebaseError(err)); }
  }

  async function syncFirebaseUser(firebaseUser, name) {
    if (syncingFirebaseUid === firebaseUser.uid && firebaseSyncPromise) return firebaseSyncPromise;
    syncingFirebaseUid = firebaseUser.uid;
    firebaseSyncPromise = (async () => {
      const token = await firebaseUser.getIdToken(true);
      window.api.setToken(token);
      const result = await window.api.post("/auth/session", { name: name || firebaseUser.displayName || "" });
      completeAuth({ token, user: result.user });
    })();
    try {
      await firebaseSyncPromise;
    } finally {
      syncingFirebaseUid = null;
      firebaseSyncPromise = null;
    }
  }

  function friendlyFirebaseError(err) {
    const messages = {
      "auth/invalid-email": "Enter a valid email address.",
      "auth/invalid-credential": "Invalid email or password.",
      "auth/invalid-login-credentials": "Invalid email or password.",
      "auth/user-not-found": "Invalid email or password.",
      "auth/wrong-password": "Invalid email or password.",
      "auth/email-already-in-use": "An account with this email already exists.",
      "auth/weak-password": "Password must be at least 8 characters.",
      "auth/popup-closed-by-user": "The Google sign-in window was closed before completing.",
      "auth/popup-blocked": "Allow pop-ups for this site, then try Google sign-in again.",
      "auth/account-exists-with-different-credential": "An account already exists with this email. Sign in using its original method.",
      "auth/requires-recent-login": "For security, sign out and sign in again before changing your email or password.",
      "auth/expired-action-code": "This reset link has expired. Request a new one.",
      "auth/invalid-action-code": "This reset link is invalid or has already been used.",
    };
    return messages[err.code] || err.message || "Authentication failed. Please try again.";
  }

  function completeAuth(res) {
    window.api.setToken(res.token);
    state.user = res.user;
    localStorage.setItem(window.APP_CONFIG.USER_KEY, JSON.stringify(res.user));
    loginForm.reset(); registerForm.reset();
    loginForm.classList.remove("was-validated"); registerForm.classList.remove("was-validated");
    showDashboard();
  }

  function handleLogout() {
    window.api.setDemoMode(false);
    window.api.clearSession();
    state.user = null;
    state.projects = [];
    state.currentProjectId = null;
    state.projectRole = null;
    state.projectMembers = [];
    state.tasks = [];
    window.firebaseAuth.signOut().catch(() => {});
    renderProjectSelector();
    showAuth();
  }

  function projectSelectionKey() {
    return `taskflow_project_id:${state.user?.id || "default"}`;
  }

  function currentProject() {
    return state.projects.find((project) => String(project.id) === String(state.currentProjectId)) || null;
  }

  function projectRoleLabel(role) {
    return ({ owner: "Owner", admin: "Admin", editor: "Editor", viewer: "Viewer" })[role] || "Member";
  }

  function projectRoleBadgeClass(role) {
    return ({ owner: "text-bg-primary", admin: "text-bg-info", editor: "text-bg-secondary", viewer: "text-bg-light text-dark" })[role] || "text-bg-secondary";
  }

  function canManageProjectRole(role) {
    return role === "owner" || role === "admin";
  }

  function canEditCurrentProject() {
    return state.projectRole === "owner" || state.projectRole === "admin" || state.projectRole === "editor";
  }

  function renderProjectSelector() {
    projectSelectMenu.replaceChildren();
    state.projects.forEach((project) => {
      const item = document.createElement("li");
      const button = document.createElement("button");
      const selected = String(project.id) === String(state.currentProjectId);
      const roleLabel = projectRoleLabel(project.role);
      button.type = "button";
      button.className = `dropdown-item${selected ? " active" : ""}`;
      button.setAttribute("aria-current", selected ? "true" : "false");
      const icon = document.createElement("i");
      icon.className = `bi ${selected ? "bi-check-circle-fill text-primary" : "bi-kanban text-secondary"}`;
      icon.setAttribute("aria-hidden", "true");
      const name = document.createElement("span");
      name.className = "project-picker-name";
      name.textContent = project.name;
      const role = document.createElement("span");
      role.className = `badge rounded-pill project-picker-role ${projectRoleBadgeClass(project.role)}`;
      role.textContent = roleLabel;
      button.append(icon, name, role);
      button.addEventListener("click", async () => {
        if (String(state.currentProjectId) === String(project.id)) return;
        state.currentProjectId = String(project.id);
        state.projectRole = project.role;
        localStorage.setItem(projectSelectionKey(), state.currentProjectId);
        renderProjectSelector();
        bootstrap.Dropdown.getOrCreateInstance(projectSelectToggle).hide();
        await loadProjectTasks();
        if (document.getElementById("projectMembersModal").classList.contains("show")) {
          await loadProjectMembers();
        }
      });
      item.appendChild(button);
      projectSelectMenu.appendChild(item);
    });
    const selectedProject = currentProject();
    projectSelectLabel.textContent = selectedProject
      ? `${selectedProject.name} · ${projectRoleLabel(selectedProject.role)}`
      : "No project";
    boardTitle.textContent = selectedProject?.name || "Project Board";
    renameProjectBtn.classList.toggle("d-none", !canManageProjectRole(selectedProject?.role));
    projectSelectToggle.disabled = state.projects.length < 2;
    manageProjectBtn.disabled = !state.currentProjectId;
    openCreateModalBtn.disabled = !canEditCurrentProject();
  }

  async function loadProjects() {
    try {
      state.projects = await window.api.get("/projects");
      const savedProjectId = localStorage.getItem(projectSelectionKey());
      const selected = state.projects.find((project) => String(project.id) === String(state.currentProjectId || savedProjectId))
        || state.projects[0]
        || null;
      state.currentProjectId = selected ? String(selected.id) : null;
      state.projectRole = selected?.role || null;
      renderProjectSelector();
      const needsWorkspace = state.projects.length === 0;
      workspaceStartView.classList.toggle("d-none", !needsWorkspace);
      boardContent.classList.toggle("d-none", needsWorkspace);
      if (needsWorkspace) profileView.classList.add("d-none");
      await loadProjectTasks();
    } catch (err) {
      state.taskLoadError = "Couldn't load projects. Check the API connection and try refreshing.";
      console.error("Failed to load projects:", err);
      renderBoard();
    }
  }

  async function loadProjectTasks() {
    if (!state.currentProjectId) {
      state.tasks = [];
      state.taskLoadError = null;
      renderBoard();
      return;
    }
    try {
      state.tasks = await window.api.get(`/projects/${state.currentProjectId}/tasks`);
      state.taskLoadError = null;
      renderBoard();
      checkDueReminders();
    } catch (err) {
      state.taskLoadError = "Couldn't load this project's tasks. Check your access and try refreshing.";
      console.error("Failed to load project tasks:", err);
      renderBoard();
    }
  }

  async function refreshCollaboration() {
    if (dashboardView.classList.contains("d-none") || window.api.demoMode || !window.api.getToken()) return;
    try {
      const previousProjectId = state.currentProjectId;
      state.projects = await window.api.get("/projects");
      let selected = state.projects.find((project) => String(project.id) === String(previousProjectId));
      if (!selected) {
        selected = state.projects.find((project) => String(project.id) === localStorage.getItem(projectSelectionKey()))
          || state.projects[0]
          || null;
      }
      state.currentProjectId = selected ? String(selected.id) : null;
      state.projectRole = selected?.role || null;
      renderProjectSelector();
      const needsWorkspace = state.projects.length === 0;
      if (needsWorkspace && profileView.classList.contains("d-none")) {
        boardContent.classList.add("d-none");
        workspaceStartView.classList.remove("d-none");
      } else if (!needsWorkspace && !profileView.classList.contains("d-none")) {
        // Keep the profile open while the project list refreshes.
      } else if (!needsWorkspace && !state.workspaceHubOpen && !workspaceStartView.classList.contains("d-none")) {
        workspaceStartView.classList.add("d-none");
        boardContent.classList.remove("d-none");
      }
      await loadProjectTasks();
      if (!document.getElementById("projectMembersModal").classList.contains("show")) return;
      await loadProjectMembers();
    } catch (err) {
      console.error("Failed to refresh collaboration data:", err);
    }
  }

  function getFilteredTasks() {
    return state.tasks.filter((task) => {
      const matchesPriority = state.priorityFilter === "all" || task.priority === state.priorityFilter;
      const q = state.searchQuery.toLowerCase();
      const matchesSearch = !q || task.title.toLowerCase().includes(q) || (task.description && task.description.toLowerCase().includes(q));
      return matchesPriority && matchesSearch;
    });
  }

  function renderBoard() {
    const statuses = ["todo", "in_progress", "done"];
    const filtered = getFilteredTasks();
    const project = currentProject();
    const projectName = project?.name || "No project selected";
    taskSummaryText.textContent = state.taskLoadError
      ? "Tasks unavailable"
      : project
        ? `${projectName} · ${filtered.length} of ${state.tasks.length} tasks shown${state.projectRole === "viewer" ? " · View only" : ""}`
        : "No projects are available for this account yet.";
    taskLoadErrorEl.textContent = state.taskLoadError || "";
    taskLoadErrorEl.classList.toggle("d-none", !state.taskLoadError);

    statuses.forEach((status) => {
      const container = document.getElementById(`list-${status}`);
      const countBadge = document.getElementById(`count-${status}`);
      const columnTasks = filtered.filter((t) => t.status === status);
      countBadge.textContent = columnTasks.length;
      container.innerHTML = "";
      if (columnTasks.length === 0) {
        if (!state.taskLoadError) {
          container.innerHTML = `<div class="text-center text-muted small py-4 border border-dashed rounded-3 bg-white bg-opacity-50">No tasks here</div>`;
        }
        return;
      }
      columnTasks.forEach((task) => container.appendChild(createTaskCard(task)));
    });
  }

  function createTaskCard(task) {
    const card = document.createElement("div");
    card.className = `task-card priority-${task.priority} shadow-sm`;
    const canEdit = canEditCurrentProject();
    card.draggable = canEdit;
    card.dataset.id = task.id;
    if (String(state.dropTaskId) === String(task.id)) card.classList.add("task-card-landing");
    const priorityLabel = task.priority.charAt(0).toUpperCase() + task.priority.slice(1);
    const dueDate = task.dueDate || task.due_date || "";
    const dueDay = dueDate ? dueDate.split("T")[0] : "";
    const today = localDateKey(new Date());
    const dueLabel = dueDay && task.status !== "done"
      ? dueDay < today ? "Overdue" : dueDay === today ? "Due today" : ""
      : "";
    const assigneeName = task.assignee_name || state.projectMembers.find((member) => String(member.id) === String(task.assignee_id))?.name;

    card.innerHTML = `
      <div class="d-flex justify-content-between align-items-start gap-2 mb-1">
        <span class="badge badge-priority-${task.priority} text-uppercase" style="font-size: 0.68rem;">${priorityLabel}</span>
        ${canEdit ? `<div class="dropdown">
          <button class="btn btn-sm btn-link text-muted p-0" type="button" data-bs-toggle="dropdown" aria-expanded="false" aria-label="Task actions"><i class="bi bi-three-dots" aria-hidden="true"></i></button>
          <ul class="dropdown-menu dropdown-menu-end shadow-sm">
            <li><button class="dropdown-item small edit-btn" type="button"><i class="bi bi-pencil me-2"></i>Edit</button></li>
            <li><hr class="dropdown-divider"></li>
            <li><button class="dropdown-item small text-danger delete-btn" type="button"><i class="bi bi-trash me-2"></i>Delete</button></li>
          </ul>
        </div>` : `<span class="badge text-bg-light">View only</span>`}
      </div>
      <div class="task-title mb-1">${escapeHtml(task.title)}</div>
      ${task.description ? `<p class="task-desc mb-2">${escapeHtml(task.description)}</p>` : ""}
      <div class="d-flex justify-content-between align-items-center mt-2 pt-2 border-top">
        <div class="d-flex flex-column gap-1">
          <small class="text-muted" style="font-size: 0.75rem;"><i class="bi bi-calendar-event me-1"></i>${dueDay ? escapeHtml(dueDay) : "No due date"} ${dueLabel ? `<span class="badge ${dueLabel === "Overdue" ? "text-bg-danger" : "text-bg-warning"} ms-1">${dueLabel}</span>` : ""}</small>
          ${assigneeName ? `<small class="text-primary-emphasis" style="font-size: 0.75rem;"><i class="bi bi-person-check me-1"></i>${escapeHtml(assigneeName)}</small>` : ""}
        </div>
        <div class="d-flex align-items-center gap-2">
        <button class="btn btn-link btn-sm px-0 task-details-btn" type="button">Details</button>
        ${canEdit ? `<div class="btn-group btn-group-sm">
          ${task.status !== "todo" ? `<button class="btn btn-outline-secondary py-0 px-1 move-prev-btn" type="button" aria-label="Move to previous column"><i class="bi bi-arrow-left-short" aria-hidden="true"></i></button>` : ""}
          ${task.status !== "done" ? `<button class="btn btn-outline-secondary py-0 px-1 move-next-btn" type="button" aria-label="Move to next column"><i class="bi bi-arrow-right-short" aria-hidden="true"></i></button>` : ""}
        </div>` : ""}
        </div>
      </div>
    `;

    const detailsButton = card.querySelector(".task-details-btn");
    detailsButton.addEventListener("click", (event) => {
      event.stopPropagation();
      openTaskDetails(task);
    });
    if (!canEdit) return card;
    card.querySelector(".edit-btn").addEventListener("click", () => openEditModal(task));
    card.querySelector(".delete-btn").addEventListener("click", () => handleDeleteTask(task.id));
    const prevBtn = card.querySelector(".move-prev-btn");
    if (prevBtn) prevBtn.addEventListener("click", () => updateTaskStatus(task.id, task.status === "done" ? "in_progress" : "todo"));
    const nextBtn = card.querySelector(".move-next-btn");
    if (nextBtn) nextBtn.addEventListener("click", () => updateTaskStatus(task.id, task.status === "todo" ? "in_progress" : "done"));

    card.addEventListener("dragstart", (event) => {
      state.draggedTaskId = task.id;
      card.classList.add("dragging");
      document.body.classList.add("task-drag-active");
      if (!event.dataTransfer) return;
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", String(task.id));

      const ghost = card.cloneNode(true);
      ghost.classList.remove("dragging", "task-card-landing");
      ghost.classList.add("task-drag-ghost");
      ghost.style.width = `${card.getBoundingClientRect().width}px`;
      document.body.appendChild(ghost);
      event.dataTransfer.setDragImage(ghost, Math.min(40, ghost.offsetWidth / 2), 24);
      window.setTimeout(() => ghost.remove(), 0);
    });
    card.addEventListener("dragend", () => {
      state.draggedTaskId = null;
      card.classList.remove("dragging");
      document.body.classList.remove("task-drag-active");
      document.querySelectorAll(".kanban-column.drag-over").forEach((column) => column.classList.remove("drag-over"));
    });
    return card;
  }

  async function loadAssigneeOptions(selectedId = null) {
    const select = document.getElementById("task-assignee");
    select.replaceChildren(new Option("Unassigned", ""));
    if (!state.currentProjectId) return;
    try {
      const result = await window.api.get(`/projects/${state.currentProjectId}/members`);
      state.projectMembers = result.members;
      result.members.forEach((member) => {
        const option = new Option(`${member.name} · ${member.role}`, String(member.id));
        select.appendChild(option);
      });
      select.value = selectedId == null ? "" : String(selectedId);
    } catch (err) {
      console.error("Couldn't load project members for task assignment:", err);
    }
  }

  async function openCreateModal() {
    if (!canEditCurrentProject()) return;
    taskModalTitle.textContent = "New Task";
    taskForm.reset(); taskForm.classList.remove("was-validated");
    document.getElementById("task-id").value = "";
    document.getElementById("task-status").value = "todo";
    document.getElementById("task-priority").value = "medium";
    await loadAssigneeOptions();
    taskModal.show();
  }

  async function openEditModal(task) {
    taskModalTitle.textContent = "Edit Task";
    taskForm.classList.remove("was-validated");
    document.getElementById("task-id").value = task.id;
    document.getElementById("task-title").value = task.title;
    document.getElementById("task-desc").value = task.description || "";
    document.getElementById("task-status").value = task.status;
    document.getElementById("task-priority").value = task.priority;
    const d = task.dueDate || task.due_date || "";
    document.getElementById("task-due-date").value = d ? d.split("T")[0] : "";
    await loadAssigneeOptions(task.assignee_id);
    taskModal.show();
  }

  async function handleSaveTask(e) {
    e.preventDefault();
    if (!canEditCurrentProject() || !state.currentProjectId) return;
    if (!taskForm.checkValidity()) { taskForm.classList.add("was-validated"); return; }
    const id = document.getElementById("task-id").value;
    const payload = {
      title: document.getElementById("task-title").value.trim(),
      description: document.getElementById("task-desc").value.trim(),
      status: document.getElementById("task-status").value,
      priority: document.getElementById("task-priority").value,
      due_date: document.getElementById("task-due-date").value || null,
      assignee_id: document.getElementById("task-assignee").value || null
    };
    try {
      if (id) {
        const updated = await window.api.put(`/tasks/${id}`, payload);
        state.tasks = state.tasks.map((t) => (String(t.id) === String(id) ? updated : t));
      } else {
        const created = await window.api.post(`/projects/${state.currentProjectId}/tasks`, payload);
        state.tasks.unshift(created);
      }
      taskModal.hide();
      renderBoard();
    } catch (err) { alert(err.message); }
  }

  async function updateTaskStatus(id, newStatus) {
    try {
      const updated = await window.api.put(`/tasks/${id}`, { status: newStatus });
      state.tasks = state.tasks.map((t) => (String(t.id) === String(id) ? updated : t));
      state.dropTaskId = id;
      renderBoard();
      state.dropTaskId = null;
      const landedCard = Array.from(document.querySelectorAll(".task-card"))
        .find((card) => card.dataset.id === String(id));
      if (landedCard) {
        landedCard.addEventListener("animationend", () => landedCard.classList.remove("task-card-landing"), { once: true });
        window.setTimeout(() => landedCard.classList.remove("task-card-landing"), 700);
      }
    } catch (err) { alert(err.message); }
  }

  async function handleDeleteTask(id) {
    if (!confirm("Delete this task?")) return;
    try {
      await window.api.delete(`/tasks/${id}`);
      state.tasks = state.tasks.filter((t) => String(t.id) !== String(id));
      renderBoard();
    } catch (err) { alert(err.message); }
  }

  async function openTaskDetails(task) {
    activeDetailTask = task;
    document.getElementById("task-details-title").textContent = task.title;
    document.getElementById("task-details-description").textContent = task.description || "No description provided.";
    taskCommentForm.classList.toggle("d-none", !canEditCurrentProject());
    document.getElementById("task-comment-readonly").classList.toggle("d-none", canEditCurrentProject());
    taskCommentForm.reset();
    taskDetailsModal.show();
    await loadTaskDiscussion();
  }

  async function loadTaskDiscussion() {
    if (!activeDetailTask) return;
    const commentsList = document.getElementById("task-comments-list");
    const activityList = document.getElementById("task-activity-list");
    commentsList.replaceChildren();
    activityList.replaceChildren();
    try {
      const [comments, activity] = await Promise.all([
        window.api.get(`/tasks/${activeDetailTask.id}/comments`),
        window.api.get(`/tasks/${activeDetailTask.id}/activity`)
      ]);
      if (!comments.length) {
        const empty = document.createElement("p");
        empty.className = "text-muted small";
        empty.textContent = "No comments yet.";
        commentsList.appendChild(empty);
      }
      comments.forEach((comment) => {
        const item = document.createElement("article");
        item.className = "border rounded-3 p-2 bg-light";
        const heading = document.createElement("div");
        heading.className = "d-flex justify-content-between gap-2 mb-1";
        const author = document.createElement("strong");
        author.className = "small text-truncate";
        author.textContent = comment.author_name || "Former member";
        const date = document.createElement("time");
        date.className = "text-muted small flex-shrink-0";
        date.dateTime = comment.created_at;
        date.textContent = new Date(comment.created_at).toLocaleString();
        const text = document.createElement("p");
        text.className = "small mb-0";
        text.textContent = comment.body;
        heading.append(author, date);
        item.append(heading, text);
        commentsList.appendChild(item);
      });
      if (!activity.length) {
        const empty = document.createElement("p");
        empty.className = "text-muted";
        empty.textContent = "No activity recorded yet.";
        activityList.appendChild(empty);
      }
      activity.forEach((entry) => {
        const item = document.createElement("div");
        item.className = "border-start border-2 ps-2 pb-3 mb-2";
        const actor = document.createElement("strong");
        actor.textContent = entry.actor_name || "Former member";
        const details = document.createElement("div");
        details.textContent = entry.details;
        const date = document.createElement("time");
        date.className = "text-muted d-block mt-1";
        date.dateTime = entry.created_at;
        date.textContent = new Date(entry.created_at).toLocaleString();
        item.append(actor, details, date);
        activityList.appendChild(item);
      });
    } catch (err) {
      const message = document.createElement("p");
      message.className = "text-danger small";
      message.textContent = err.message || "Couldn't load task discussion.";
      commentsList.appendChild(message);
    }
  }

  async function handlePostComment(event) {
    event.preventDefault();
    if (!activeDetailTask || !canEditCurrentProject()) return;
    const input = document.getElementById("task-comment-input");
    const body = input.value.trim();
    if (!body) return;
    try {
      await window.api.post(`/tasks/${activeDetailTask.id}/comments`, { body });
      taskCommentForm.reset();
      await loadTaskDiscussion();
    } catch (err) {
      alert(err.message || "Couldn't post the comment.");
    }
  }

  function localDateKey(date) {
    const pad = (number) => String(number).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function remindersEnabled() {
    return localStorage.getItem(`taskflow_reminders:${state.user?.id || "default"}`) === "true";
  }

  function updateRemindersButton() {
    const enabled = remindersEnabled() && "Notification" in window && Notification.permission === "granted";
    remindersBtn.innerHTML = `<i class="bi ${enabled ? "bi-bell-fill" : "bi-bell"} me-1" aria-hidden="true"></i><span>Reminders ${enabled ? "on" : "off"}</span>`;
    remindersBtn.setAttribute("aria-label", enabled ? "Disable due date reminders" : "Enable due date reminders");
  }

  async function toggleDueReminders() {
    if (!("Notification" in window)) {
      alert("This browser does not support reminders.");
      return;
    }
    const key = `taskflow_reminders:${state.user?.id || "default"}`;
    if (remindersEnabled() && Notification.permission === "granted") {
      localStorage.removeItem(key);
      updateRemindersButton();
      return;
    }
    const permission = Notification.permission === "default"
      ? await Notification.requestPermission()
      : Notification.permission;
    if (permission !== "granted") {
      alert("Allow notifications in your browser settings to turn on due date reminders.");
      updateRemindersButton();
      return;
    }
    localStorage.setItem(key, "true");
    updateRemindersButton();
    checkDueReminders();
  }

  function checkDueReminders() {
    if (!remindersEnabled() || !("Notification" in window) || Notification.permission !== "granted") return;
    const today = localDateKey(new Date());
    const userKey = state.user?.id || "default";
    state.tasks.forEach((task) => {
      const due = (task.dueDate || task.due_date || "").split("T")[0];
      if (!due || due > today || task.status === "done") return;
      const reminderKey = `taskflow_reminded:${userKey}:${task.id}`;
      if (localStorage.getItem(reminderKey) === due) return;
      new Notification(due < today ? "Overdue task" : "Task due today", {
        body: task.title,
        tag: `taskflow-${task.id}`
      });
      localStorage.setItem(reminderKey, due);
    });
  }

  async function openProjectMembers() {
    const project = currentProject();
    if (!project) return;
    document.getElementById("members-project-name").textContent = project.name;
    membersAlert.classList.add("d-none");
    membersAlert.textContent = "";
    projectMembersModal.show();
    await loadProjectMembers();
  }

  function showWorkspaceAlert(message, style = "danger") {
    const alert = document.getElementById("workspace-alert");
    alert.textContent = message;
    alert.className = `alert alert-${style} mx-auto`;
    alert.style.maxWidth = "820px";
  }

  async function handleCreateProject(e) {
    e.preventDefault();
    const input = document.getElementById("new-project-name");
    if (!createProjectForm.checkValidity()) {
      createProjectForm.classList.add("was-validated");
      return;
    }
    try {
      const project = await window.api.post("/projects", { name: input.value.trim() });
      state.workspaceHubOpen = false;
      localStorage.setItem(projectSelectionKey(), String(project.id));
      createProjectForm.reset();
      createProjectForm.classList.remove("was-validated");
      await loadProjects();
    } catch (err) {
      showWorkspaceAlert(err.message || "Couldn't create the project.");
    }
  }

  async function handleJoinProject(e) {
    e.preventDefault();
    const input = document.getElementById("join-project-code");
    if (!joinProjectForm.checkValidity()) {
      joinProjectForm.classList.add("was-validated");
      return;
    }
    try {
      const joined = await window.api.post("/projects/join", { code: input.value.trim().toUpperCase() });
      state.workspaceHubOpen = false;
      localStorage.setItem(projectSelectionKey(), String(joined.projectId));
      joinProjectForm.reset();
      joinProjectForm.classList.remove("was-validated");
      await loadProjects();
    } catch (err) {
      showWorkspaceAlert(err.message || "Couldn't join with that code.");
    }
  }

  async function loadInviteCodeStatus() {
    const resultPanel = document.getElementById("invite-code-result");
    const note = document.getElementById("active-invite-note");
    const revoke = document.getElementById("revoke-invite-code-btn");
    resultPanel.classList.add("d-none");
    note.classList.add("d-none");
    revoke.classList.add("d-none");
    try {
      const active = await window.api.get(`/projects/${state.currentProjectId}/invite-code`);
      if (!active) return;
      const expires = new Date(active.expires_at).toLocaleDateString();
      note.textContent = `An ${projectRoleLabel(active.role)} join code is active until ${expires}. Generate a new code to replace it.`;
      note.classList.remove("d-none");
      revoke.classList.remove("d-none");
    } catch (err) {
      showMembersError(err.message || "Couldn't check the join code.");
    }
  }

  async function handleCreateInviteCode(e) {
    e.preventDefault();
    try {
      const invite = await window.api.post(`/projects/${state.currentProjectId}/invite-code`, {
        role: document.getElementById("invite-role").value
      });
      document.getElementById("invite-code-value").value = invite.code;
      document.getElementById("invite-code-expiry").textContent = `Expires ${new Date(invite.expiresAt).toLocaleString()}. Copy it now; it is only shown once.`;
      document.getElementById("invite-code-result").classList.remove("d-none");
      await loadInviteCodeStatus();
      document.getElementById("invite-code-result").classList.remove("d-none");
    } catch (err) {
      showMembersError(err.message || "Couldn't create a join code.");
    }
  }

  async function copyInviteCode() {
    const code = document.getElementById("invite-code-value").value;
    try {
      await navigator.clipboard.writeText(code);
      showMembersError("Code copied to clipboard.");
      membersAlert.classList.remove("alert-danger");
      membersAlert.classList.add("alert-success");
    } catch {
      document.getElementById("invite-code-value").select();
      showMembersError("Select and copy the code above.");
    }
  }

  async function revokeInviteCode() {
    if (!confirm("Revoke this join code? Anyone who has it will no longer be able to use it.")) return;
    try {
      await window.api.delete(`/projects/${state.currentProjectId}/invite-code`);
      document.getElementById("invite-code-result").classList.add("d-none");
      await loadInviteCodeStatus();
    } catch (err) {
      showMembersError(err.message || "Couldn't revoke the join code.");
    }
  }

  function openRenameProject() {
    const project = currentProject();
    if (!project || !canManageProjectRole(project.role)) return;
    const input = document.getElementById("project-name-input");
    input.value = project.name;
    input.classList.remove("is-invalid");
    document.getElementById("project-description-input").value = project.description || "";
    document.getElementById("delete-project-section").classList.toggle("d-none", project.role !== "owner");
    renameProjectForm.classList.remove("was-validated");
    const alert = document.getElementById("rename-project-alert");
    alert.classList.add("d-none");
    alert.textContent = "";
    renameProjectModal.show();
    window.setTimeout(() => input.focus(), 150);
  }

  async function handleRenameProject(e) {
    e.preventDefault();
    const project = currentProject();
    const input = document.getElementById("project-name-input");
    const name = input.value.trim();
    const description = document.getElementById("project-description-input").value.trim();
    const alert = document.getElementById("rename-project-alert");
    if (!project || !canManageProjectRole(project.role)) return;
    if (!name || name.length > 120) {
      input.classList.add("is-invalid");
      return;
    }
    try {
      await window.api.put(`/projects/${project.id}`, { name, description });
      state.projects = state.projects.map((item) => String(item.id) === String(project.id) ? { ...item, name, description } : item);
      renderProjectSelector();
      renderBoard();
      renameProjectModal.hide();
    } catch (err) {
      alert.textContent = err.message || "Couldn't rename this board.";
      alert.classList.remove("d-none");
    }
  }

  async function loadProjectMembers() {
    if (!state.currentProjectId) return;
    try {
      const result = await window.api.get(`/projects/${state.currentProjectId}/members`);
      state.projectRole = result.role;
      state.projectMembers = result.members;
      document.getElementById("members-project-name").textContent = currentProject()?.name || "";
      document.getElementById("members-count-label").textContent = `${result.members.length} ${result.members.length === 1 ? "member" : "members"}`;
      const canManageTeam = canManageProjectRole(state.projectRole);
      addMemberForm.classList.toggle("d-none", !canManageTeam);
      inviteCodePanel.classList.toggle("d-none", !canManageTeam);
      document.getElementById("members-readonly-note").classList.toggle("d-none", canManageTeam);
      const isOwner = state.projectRole === "owner";
      ["member-role", "invite-role"].forEach((id) => {
        const select = document.getElementById(id);
        const adminOption = select.querySelector('option[value="admin"]');
        adminOption.hidden = !isOwner;
        adminOption.disabled = !isOwner;
        if (!isOwner && select.value === "admin") select.value = "editor";
      });
      document.getElementById("leave-project-section").classList.toggle("d-none", isOwner);
      renderProjectSelector();
      renderBoard();
      renderProjectMembers();
      if (canManageTeam) await loadInviteCodeStatus();
      else {
        document.getElementById("invite-code-result").classList.add("d-none");
        document.getElementById("active-invite-note").classList.add("d-none");
        document.getElementById("revoke-invite-code-btn").classList.add("d-none");
      }
    } catch (err) {
      showMembersError(err.message || "Couldn't load the project team.");
    }
  }

  function renderProjectMembers() {
    projectMembersList.replaceChildren();
    state.projectMembers.forEach((member) => {
      const row = document.createElement("div");
      row.className = "list-group-item d-flex justify-content-between align-items-center gap-3";

      const identity = document.createElement("div");
      identity.className = "min-w-0";
      const name = document.createElement("div");
      name.className = "fw-semibold text-truncate";
      name.textContent = member.name;
      const email = document.createElement("div");
      email.className = "text-muted small text-truncate";
      email.textContent = member.email;
      const joined = document.createElement("div");
      joined.className = "text-muted small";
      joined.textContent = member.joined_at ? `Joined ${new Date(member.joined_at).toLocaleDateString()}` : "";
      identity.append(name, email, joined);
      row.appendChild(identity);

      const isOwner = state.projectRole === "owner";
      const canManageThisMember = canManageProjectRole(state.projectRole)
        && member.role !== "owner"
        && (isOwner || member.role !== "admin");
      if (canManageThisMember) {
        const controls = document.createElement("div");
        controls.className = "d-flex align-items-center gap-2 flex-shrink-0";
        const roleSelect = document.createElement("select");
        roleSelect.className = "form-select form-select-sm";
        roleSelect.setAttribute("aria-label", `Role for ${member.name}`);
        roleSelect.innerHTML = isOwner
          ? '<option value="admin">Admin</option><option value="editor">Editor</option><option value="viewer">Viewer</option>'
          : '<option value="editor">Editor</option><option value="viewer">Viewer</option>';
        roleSelect.value = member.role;
        roleSelect.addEventListener("change", () => updateMemberRole(member.id, roleSelect.value));
        const removeButton = document.createElement("button");
        removeButton.type = "button";
        removeButton.className = "btn btn-outline-danger btn-sm";
        removeButton.setAttribute("aria-label", `Remove ${member.name}`);
        removeButton.innerHTML = '<i class="bi bi-person-dash"></i>';
        removeButton.addEventListener("click", () => removeProjectMember(member));
        controls.append(roleSelect, removeButton);
        if (isOwner) {
          const transferButton = document.createElement("button");
          transferButton.type = "button";
          transferButton.className = "btn btn-outline-warning btn-sm";
          transferButton.title = `Make ${member.name} the owner`;
          transferButton.setAttribute("aria-label", `Make ${member.name} the project owner`);
          transferButton.innerHTML = '<i class="bi bi-award" aria-hidden="true"></i>';
          transferButton.addEventListener("click", () => transferOwnership(member));
          controls.appendChild(transferButton);
        }
        row.appendChild(controls);
      } else {
        const role = document.createElement("span");
        role.className = `badge ${projectRoleBadgeClass(member.role)}`;
        role.textContent = projectRoleLabel(member.role);
        row.appendChild(role);
      }
      projectMembersList.appendChild(row);
    });
  }

  async function handleAddMember(e) {
    e.preventDefault();
    membersAlert.classList.add("d-none");
    if (!addMemberForm.checkValidity()) {
      addMemberForm.classList.add("was-validated");
      return;
    }
    const email = document.getElementById("member-email").value.trim();
    const role = document.getElementById("member-role").value;
    try {
      await window.api.post(`/projects/${state.currentProjectId}/members`, { email, role });
      addMemberForm.reset();
      document.getElementById("member-role").value = "editor";
      await loadProjectMembers();
      await loadProjects();
    } catch (err) {
      showMembersError(err.message || "Couldn't add this teammate.");
    }
  }

  async function updateMemberRole(userId, role) {
    try {
      await window.api.put(`/projects/${state.currentProjectId}/members/${userId}`, { role });
      await loadProjectMembers();
    } catch (err) {
      showMembersError(err.message || "Couldn't update this role.");
      await loadProjectMembers();
    }
  }

  async function removeProjectMember(member) {
    if (!confirm(`Remove ${member.name} from this project?`)) return;
    try {
      await window.api.delete(`/projects/${state.currentProjectId}/members/${member.id}`);
      await loadProjectMembers();
    } catch (err) {
      showMembersError(err.message || "Couldn't remove this teammate.");
    }
  }

  async function transferOwnership(member) {
    if (!confirm(`Make ${member.name} the owner of this project? You will become an Admin and can no longer delete the project.`)) return;
    try {
      await window.api.post(`/projects/${state.currentProjectId}/transfer-ownership`, { userId: member.id });
      await loadProjects();
      await loadProjectMembers();
    } catch (err) {
      showMembersError(err.message || "Couldn't transfer ownership.");
    }
  }

  async function leaveProject() {
    const project = currentProject();
    if (!project || !confirm(`Leave “${project.name}”? You will need a new invitation to rejoin.`)) return;
    try {
      await window.api.post(`/projects/${project.id}/leave`, {});
      localStorage.removeItem(projectSelectionKey());
      state.currentProjectId = null;
      projectMembersModal.hide();
      await loadProjects();
    } catch (err) {
      showMembersError(err.message || "Couldn't leave this project.");
    }
  }

  async function deleteProject() {
    const project = currentProject();
    if (!project || project.role !== "owner") return;
    const typed = prompt(`This permanently deletes “${project.name}” and all of its tasks for every member.\n\nType the project name to confirm:`);
    if (typed === null) return;
    const alert = document.getElementById("rename-project-alert");
    if (typed.trim() !== project.name) {
      alert.textContent = "The name didn't match, so nothing was deleted.";
      alert.classList.remove("d-none");
      return;
    }
    try {
      await window.api.delete(`/projects/${project.id}`);
      localStorage.removeItem(projectSelectionKey());
      state.currentProjectId = null;
      renameProjectModal.hide();
      await loadProjects();
    } catch (err) {
      alert.textContent = err.message || "Couldn't delete this project.";
      alert.classList.remove("d-none");
    }
  }

  function showAccountDataAlert(message, style) {
    const alert = document.getElementById("account-data-alert");
    alert.textContent = message;
    alert.className = `alert alert-${style} py-2`;
  }

  async function exportMyData() {
    try {
      const data = await window.api.get("/users/me/export");
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "taskflow-data-export.json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      showAccountDataAlert("Your data export has been downloaded.", "success");
    } catch (err) {
      showAccountDataAlert(err.message || "Couldn't export your data.", "danger");
    }
  }

  async function deleteMyAccount() {
    const email = state.user?.email || "";
    const typed = prompt(`This permanently deletes your TaskFlow account and cannot be undone.\n\nType your email address (${email}) to confirm:`);
    if (typed === null) return;
    if (typed.trim().toLowerCase() !== email.toLowerCase()) {
      showAccountDataAlert("The email didn't match, so your account was not deleted.", "warning");
      return;
    }
    try {
      await window.api.delete("/users/me");
      handleLogout();
      showAuthError("Your account has been deleted.");
    } catch (err) {
      showAccountDataAlert(err.message || "Couldn't delete your account.", "danger");
    }
  }

  function showMembersError(message) {
    membersAlert.textContent = message;
    membersAlert.className = "alert alert-danger py-2 small";
    membersAlert.classList.remove("d-none");
  }

  function bindEvents() {
    loginForm.addEventListener("submit", handleLogin);
    registerForm.addEventListener("submit", handleRegister);
    document.getElementById("google-sign-in-btn").addEventListener("click", handleGoogleSignIn);
    document.getElementById("google-register-btn").addEventListener("click", () => {
      const terms = document.getElementById("reg-terms");
      if (!terms.checked) {
        terms.classList.add("is-invalid");
        showAuthError("Accept the Terms of Service to create an account.");
        return;
      }
      terms.classList.remove("is-invalid");
      handleGoogleSignIn();
    });
    document.getElementById("forgot-password-btn").addEventListener("click", () => {
      document.getElementById("reset-request-email").value = document.getElementById("login-email").value.trim();
      document.getElementById("forgot-password-alert").className = "alert d-none py-2 small";
      forgotPasswordModal.show();
    });
    forgotPasswordForm.addEventListener("submit", handleForgotPassword);
    resetPasswordForm.addEventListener("submit", handleResetPassword);
    demoLoginBtn.addEventListener("click", () => {
      if (window.APP_CONFIG.ENV !== "development") return;
      window.api.setDemoMode(true);
      completeAuth({ token: "demo-session", user: { id: "demo", name: "Demo User", email: "demo@taskflow.pro" } });
    });
    logoutBtn.addEventListener("click", handleLogout);
    profileBtn.addEventListener("click", openProfile);
    projectsHubBtn.addEventListener("click", () => {
      state.workspaceHubOpen = true;
      profileView.classList.add("d-none");
      boardContent.classList.add("d-none");
      workspaceStartView.classList.remove("d-none");
      document.getElementById("workspace-back-btn").classList.toggle("d-none", state.projects.length === 0);
      document.getElementById("workspace-alert").classList.add("d-none");
    });
    document.getElementById("workspace-back-btn").addEventListener("click", () => {
      state.workspaceHubOpen = false;
      workspaceStartView.classList.add("d-none");
      boardContent.classList.toggle("d-none", state.projects.length === 0);
      if (!state.projects.length) workspaceStartView.classList.remove("d-none");
    });
    document.getElementById("back-to-board-btn").addEventListener("click", () => {
      profileView.classList.add("d-none");
      if (state.projects.length) boardContent.classList.remove("d-none");
      else workspaceStartView.classList.remove("d-none");
    });
    profileForm.addEventListener("submit", handleSaveProfile);
    createProjectForm.addEventListener("submit", handleCreateProject);
    joinProjectForm.addEventListener("submit", handleJoinProject);
    window.addEventListener("auth:unauthorized", handleLogout);
    openCreateModalBtn.addEventListener("click", openCreateModal);
    manageProjectBtn.addEventListener("click", openProjectMembers);
    renameProjectBtn.addEventListener("click", openRenameProject);
    renameProjectForm.addEventListener("submit", handleRenameProject);
    addMemberForm.addEventListener("submit", handleAddMember);
    createInviteForm.addEventListener("submit", handleCreateInviteCode);
    document.getElementById("copy-invite-code-btn").addEventListener("click", copyInviteCode);
    document.getElementById("revoke-invite-code-btn").addEventListener("click", revokeInviteCode);
    taskForm.addEventListener("submit", handleSaveTask);
    taskCommentForm.addEventListener("submit", handlePostComment);
    searchInput.addEventListener("input", (e) => { state.searchQuery = e.target.value; renderBoard(); });
    priorityFilter.addEventListener("change", (e) => { state.priorityFilter = e.target.value; renderBoard(); });
    remindersBtn.addEventListener("click", toggleDueReminders);
    document.getElementById("delete-project-btn").addEventListener("click", deleteProject);
    document.getElementById("leave-project-btn").addEventListener("click", leaveProject);
    document.getElementById("export-data-btn").addEventListener("click", exportMyData);
    document.getElementById("delete-account-btn").addEventListener("click", deleteMyAccount);

    document.querySelectorAll(".kanban-column").forEach((col) => {
      col.addEventListener("dragover", (e) => { e.preventDefault(); col.classList.add("drag-over"); });
      col.addEventListener("dragenter", (e) => {
        e.preventDefault();
        col.classList.add("drag-over");
      });
      col.addEventListener("dragleave", (e) => {
        if (e.relatedTarget && col.contains(e.relatedTarget)) return;
        col.classList.remove("drag-over");
      });
      col.addEventListener("drop", (e) => {
        e.preventDefault();
        col.classList.remove("drag-over");
        const targetStatus = col.dataset.status;
        const draggedId = state.draggedTaskId || e.dataTransfer?.getData("text/plain");
        if (!draggedId || !targetStatus) return;
        const task = state.tasks.find((item) => String(item.id) === String(draggedId));
        if (task && task.status !== targetStatus) updateTaskStatus(draggedId, targetStatus);
      });
    });
  }

  function escapeHtml(str) {
    const div = document.createElement("div");
    div.textContent = str;
    return div.innerHTML;
  }

  init();
});
