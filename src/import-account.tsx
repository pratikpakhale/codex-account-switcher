import { Form, ActionPanel, Action, showToast, Toast, Icon, launchCommand, LaunchType } from "@raycast/api";
import { useState, useEffect } from "react";
import {
  getCurrentAuth,
  extractEmailFromAuth,
  extractPlanFromAuth,
  saveProfile,
  findProfileByEmail,
  Profile,
} from "./utils";

export default function ImportAccount() {
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState<string | undefined>();
  const [authInfo, setAuthInfo] = useState<{ email: string; plan: string; mode: string } | null>(null);
  const [isNewAccount, setIsNewAccount] = useState(false);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(true);

  async function openListWithHighlight(profileName: string) {
    await launchCommand({
      name: "list-accounts",
      type: LaunchType.UserInitiated,
      context: { highlightProfile: profileName },
    });
  }

  useEffect(() => {
    (async () => {
      const auth = await getCurrentAuth();
      if (!auth) {
        await showToast({
          style: Toast.Style.Failure,
          title: "No Codex auth found",
          message: "Run `codex` to set up your account first",
        });
        setLoading(false);
        return;
      }

      const email = extractEmailFromAuth(auth);
      const plan = extractPlanFromAuth(auth);
      setAuthInfo({ email, plan, mode: auth.auth_mode });

      const existing = await findProfileByEmail(email);
      if (existing) {
        existing.auth = auth;
        existing.plan = plan;
        await saveProfile(existing);
        await showToast({
          style: Toast.Style.Success,
          title: `Updated "${existing.name}"`,
          message: `${email} — refreshed auth tokens`,
        });
        setDone(true);
        await openListWithHighlight(existing.name);
        return;
      }

      setIsNewAccount(true);
      setLoading(false);
    })();
  }, []);

  async function handleSubmit() {
    if (!name.trim()) {
      setNameError("Give this profile a name");
      return;
    }

    const auth = await getCurrentAuth();
    if (!auth) {
      await showToast({ style: Toast.Style.Failure, title: "No auth.json found" });
      return;
    }

    const profile: Profile = {
      name: name.trim(),
      email: extractEmailFromAuth(auth),
      plan: extractPlanFromAuth(auth),
      auth,
      createdAt: new Date().toISOString(),
    };

    await saveProfile(profile);
    await showToast({ style: Toast.Style.Success, title: `Saved "${profile.name}"` });
    await openListWithHighlight(profile.name);
  }

  if (done) return null;

  return (
    <Form
      isLoading={loading}
      navigationTitle="Import Codex Account"
      actions={
        <ActionPanel>
          {isNewAccount && (
            <Action.SubmitForm title="Save Profile" icon={Icon.CheckCircle} onSubmit={handleSubmit} />
          )}
        </ActionPanel>
      }
    >
      {authInfo && (
        <>
          <Form.Description title="Email" text={authInfo.email} />
          <Form.Description title="Plan" text={authInfo.plan} />
          <Form.Description title="Auth" text={authInfo.mode} />
          <Form.Separator />
        </>
      )}
      {isNewAccount && (
        <Form.TextField
          id="name"
          title="Profile Name"
          placeholder="e.g. Work, Personal, Client-X"
          info="A friendly label to identify this account when switching"
          autoFocus
          value={name}
          onChange={(val) => {
            setName(val);
            setNameError(undefined);
          }}
          error={nameError}
        />
      )}
    </Form>
  );
}
