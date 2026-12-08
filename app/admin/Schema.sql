-- WARNING: This schema is for context only and is not meant to be run.
-- Table order and constraints may not be valid for execution.

CREATE TABLE public.workspaces (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  slack_team_id text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  teams_tenant_id text,
  messaging_provider text NOT NULL DEFAULT 'slack'::text CHECK (messaging_provider = ANY (ARRAY['slack'::text, 'teams'::text])),
  CONSTRAINT workspaces_pkey PRIMARY KEY (id)
);
CREATE TABLE public.admin_users (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  email text NOT NULL UNIQUE,
  is_main_admin boolean NOT NULL DEFAULT false,
  workspace_id uuid NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT admin_users_pkey PRIMARY KEY (id),
  CONSTRAINT admin_users_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id)
);
CREATE TABLE public.departments (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  name text NOT NULL,
  workspace_id uuid NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT departments_pkey PRIMARY KEY (id),
  CONSTRAINT departments_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id)
);
CREATE TABLE public.org_users (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  name text NOT NULL,
  department_id bigint NOT NULL,
  workspace_id uuid NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT org_users_pkey PRIMARY KEY (id),
  CONSTRAINT org_users_department_id_fkey FOREIGN KEY (department_id) REFERENCES public.departments(id),
  CONSTRAINT org_users_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id)
);
CREATE TABLE public.checklists (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  title text NOT NULL,
  created_by text,
  is_large_checklist boolean NOT NULL DEFAULT false,
  department_id bigint,
  workspace_id uuid NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT checklists_pkey PRIMARY KEY (id),
  CONSTRAINT checklists_department_id_fkey FOREIGN KEY (department_id) REFERENCES public.departments(id),
  CONSTRAINT checklists_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id)
);
CREATE TABLE public.checklist_departments (
  checklist_id bigint NOT NULL,
  department_id bigint NOT NULL,
  CONSTRAINT checklist_departments_pkey PRIMARY KEY (checklist_id, department_id),
  CONSTRAINT checklist_departments_checklist_id_fkey FOREIGN KEY (checklist_id) REFERENCES public.checklists(id),
  CONSTRAINT checklist_departments_department_id_fkey FOREIGN KEY (department_id) REFERENCES public.departments(id)
);
CREATE TABLE public.checklist_sections (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  checklist_id bigint NOT NULL,
  title text NOT NULL,
  order_index integer NOT NULL DEFAULT 0,
  CONSTRAINT checklist_sections_pkey PRIMARY KEY (id),
  CONSTRAINT checklist_sections_checklist_id_fkey FOREIGN KEY (checklist_id) REFERENCES public.checklists(id)
);
CREATE TABLE public.checklist_items (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  checklist_id bigint NOT NULL,
  section_id bigint NOT NULL,
  label text NOT NULL,
  order_index integer NOT NULL DEFAULT 0,
  type text NOT NULL DEFAULT 'checkbox'::text,
  CONSTRAINT checklist_items_pkey PRIMARY KEY (id),
  CONSTRAINT checklist_items_checklist_id_fkey FOREIGN KEY (checklist_id) REFERENCES public.checklists(id),
  CONSTRAINT checklist_items_section_id_fkey FOREIGN KEY (section_id) REFERENCES public.checklist_sections(id)
);
CREATE TABLE public.sub_admin_checklists (
  sub_admin_id bigint NOT NULL,
  checklist_id bigint NOT NULL,
  CONSTRAINT sub_admin_checklists_pkey PRIMARY KEY (sub_admin_id, checklist_id),
  CONSTRAINT sub_admin_checklists_sub_admin_id_fkey FOREIGN KEY (sub_admin_id) REFERENCES public.admin_users(id),
  CONSTRAINT sub_admin_checklists_checklist_id_fkey FOREIGN KEY (checklist_id) REFERENCES public.checklists(id)
);
CREATE TABLE public.responses (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  checklist_id bigint NOT NULL,
  submitted_by text NOT NULL,
  reason text,
  department_id bigint,
  department_name text,
  user_id bigint,
  other_user_name text,
  workspace_id uuid NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT responses_pkey PRIMARY KEY (id),
  CONSTRAINT responses_checklist_id_fkey FOREIGN KEY (checklist_id) REFERENCES public.checklists(id),
  CONSTRAINT responses_department_id_fkey FOREIGN KEY (department_id) REFERENCES public.departments(id),
  CONSTRAINT responses_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.org_users(id),
  CONSTRAINT responses_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id)
);
CREATE TABLE public.response_items (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  response_id bigint NOT NULL,
  checklist_item_id bigint NOT NULL,
  value text NOT NULL,
  CONSTRAINT response_items_pkey PRIMARY KEY (id),
  CONSTRAINT response_items_response_id_fkey FOREIGN KEY (response_id) REFERENCES public.responses(id),
  CONSTRAINT response_items_checklist_item_id_fkey FOREIGN KEY (checklist_item_id) REFERENCES public.checklist_items(id)
);
CREATE TABLE public.response_approvals (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  response_id bigint NOT NULL UNIQUE,
  reason text,
  approved_by text,
  approved_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT response_approvals_pkey PRIMARY KEY (id),
  CONSTRAINT response_approvals_response_id_fkey FOREIGN KEY (response_id) REFERENCES public.responses(id)
);
CREATE TABLE public.slack_configs (
  workspace_id uuid NOT NULL,
  bot_token text,
  approval_url text,
  security_url text,
  reminder_url text,
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT slack_configs_pkey PRIMARY KEY (workspace_id),
  CONSTRAINT slack_configs_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id)
);
CREATE TABLE public.department_slack_configs (
  department_id bigint NOT NULL,
  bot_token text,
  slack_team_id text,
  approval_url text,
  security_url text,
  reminder_url text,
  CONSTRAINT department_slack_configs_pkey PRIMARY KEY (department_id),
  CONSTRAINT department_slack_configs_department_id_fkey FOREIGN KEY (department_id) REFERENCES public.departments(id)
);
CREATE TABLE public.checklist_slack_configs (
  checklist_id bigint NOT NULL,
  bot_token text,
  slack_team_id text,
  approval_url text,
  security_url text,
  reminder_url text,
  CONSTRAINT checklist_slack_configs_pkey PRIMARY KEY (checklist_id),
  CONSTRAINT checklist_slack_configs_checklist_id_fkey FOREIGN KEY (checklist_id) REFERENCES public.checklists(id)
);
CREATE TABLE public.workspace_holidays (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  workspace_id uuid NOT NULL,
  holiday_date date NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT workspace_holidays_pkey PRIMARY KEY (id),
  CONSTRAINT workspace_holidays_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id)
);
CREATE TABLE public.reminder_runs (
  id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  workspace_id uuid NOT NULL,
  run_date date NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT reminder_runs_pkey PRIMARY KEY (id),
  CONSTRAINT reminder_runs_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id)
);
CREATE TABLE public.teams_configs (
  workspace_id uuid NOT NULL,
  approval_conversation_id text,
  security_conversation_id text,
  reminder_conversation_id text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT teams_configs_pkey PRIMARY KEY (workspace_id),
  CONSTRAINT teams_configs_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id)
);
CREATE TABLE public.teams_installations (
  id bigint NOT NULL DEFAULT nextval('teams_installations_id_seq'::regclass),
  conversation_id text NOT NULL UNIQUE,
  tenant_id text NOT NULL,
  workspace_id uuid,
  conversation_type text,
  display_name text,
  installed_at timestamp with time zone NOT NULL DEFAULT now(),
  removed_at timestamp with time zone,
  CONSTRAINT teams_installations_pkey PRIMARY KEY (id),
  CONSTRAINT teams_installations_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id)
);
CREATE TABLE public.teams_claim_codes (
  code text NOT NULL,
  workspace_id uuid NOT NULL,
  created_by text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  expires_at timestamp with time zone NOT NULL,
  used_at timestamp with time zone,
  CONSTRAINT teams_claim_codes_pkey PRIMARY KEY (code),
  CONSTRAINT teams_claim_codes_workspace_id_fkey FOREIGN KEY (workspace_id) REFERENCES public.workspaces(id)
);
CREATE TABLE public.department_teams_configs (
  department_id bigint NOT NULL,
  approval_conversation_id text,
  security_conversation_id text,
  reminder_conversation_id text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT department_teams_configs_pkey PRIMARY KEY (department_id),
  CONSTRAINT department_teams_configs_department_id_fkey FOREIGN KEY (department_id) REFERENCES public.departments(id)
);
CREATE TABLE public.checklist_teams_configs (
  checklist_id bigint NOT NULL,
  approval_conversation_id text,
  security_conversation_id text,
  reminder_conversation_id text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT checklist_teams_configs_pkey PRIMARY KEY (checklist_id),
  CONSTRAINT checklist_teams_configs_checklist_id_fkey FOREIGN KEY (checklist_id) REFERENCES public.checklists(id)
);