import {
  List,
  ActionPanel,
  Action,
  Icon,
  Color,
  confirmAlert,
  showToast,
  Toast,
  Alert,
  LaunchProps,
} from "@raycast/api";
import { usePromise } from "@raycast/utils";
import { useState, useEffect } from "react";
import {
  listProfiles,
  applyProfile,
  deleteProfile,
  getActiveAccountId,
  fetchRateLimits,
  formatWindowLabel,
  formatResetTime,
  Profile,
  RateLimitUsage,
  RateLimitWindow,
} from "./utils";

interface ListContext {
  highlightProfile?: string;
}

function usageColor(percent: number): Color {
  if (percent >= 90) return Color.Red;
  if (percent >= 70) return Color.Orange;
  if (percent >= 40) return Color.Yellow;
  return Color.Green;
}

function usageIcon(percent: number): Icon {
  if (percent >= 100) return Icon.CircleProgress100;
  if (percent >= 75) return Icon.CircleProgress75;
  if (percent >= 50) return Icon.CircleProgress50;
  if (percent >= 25) return Icon.CircleProgress25;
  return Icon.CircleProgress;
}

function WindowMetadata({
  label,
  window,
}: {
  label: string;
  window: RateLimitWindow;
}) {
  const Metadata = List.Item.Detail.Metadata;
  const percent = Math.round(window.used_percent);
  const remaining = Math.max(0, 100 - percent);
  const exhausted = percent >= 100;

  return (
    <>
      <Metadata.Label
        title={label}
        icon={{ source: usageIcon(percent), tintColor: usageColor(percent) }}
        text={{ value: `${percent}% used`, color: usageColor(percent) }}
      />
      {exhausted ? (
        <Metadata.Label
          title="Resets In"
          icon={Icon.Clock}
          text={{ value: formatResetTime(window.reset_at), color: Color.Red }}
        />
      ) : (
        <Metadata.Label
          title="Remaining"
          icon={Icon.Gauge}
          text={{ value: `~${remaining}%`, color: Color.Green }}
        />
      )}
    </>
  );
}

function ProfileDetail({
  profile,
  usage,
}: {
  profile: Profile;
  usage: RateLimitUsage | null | undefined;
}) {
  const Metadata = List.Item.Detail.Metadata;

  return (
    <List.Item.Detail
      metadata={
        <Metadata>
          {/* --- Account Info --- */}
          <Metadata.Label title="Email" icon={Icon.Envelope} text={profile.email} />
          <Metadata.TagList title="Plan">
            <Metadata.TagList.Item
              text={profile.plan}
              color={profile.plan === "pro" ? Color.Purple : profile.plan === "plus" ? Color.Blue : Color.SecondaryText}
            />
          </Metadata.TagList>
          <Metadata.Label title="Auth Mode" icon={Icon.Key} text={profile.auth.auth_mode} />
          <Metadata.Label title="Saved" icon={Icon.Calendar} text={new Date(profile.createdAt).toLocaleDateString()} />

          <Metadata.Separator />

          {/* --- Rate Limits --- */}
          {usage === undefined ? (
            <Metadata.Label title="Rate Limits" icon={Icon.Clock} text="Loading..." />
          ) : usage === null ? (
            <Metadata.Label
              title="Rate Limits"
              icon={Icon.ExclamationMark}
              text={{ value: "Unable to fetch — token may be expired", color: Color.Orange }}
            />
          ) : (
            <>
              {usage.rate_limit.limit_reached && (
                <Metadata.TagList title="Status">
                  <Metadata.TagList.Item text="Rate Limited" color={Color.Red} />
                </Metadata.TagList>
              )}

              {usage.rate_limit.primary_window && (
                <WindowMetadata
                  label={`${formatWindowLabel(usage.rate_limit.primary_window.limit_window_seconds)} Limit`}
                  window={usage.rate_limit.primary_window}
                />
              )}

              {usage.rate_limit.primary_window && usage.rate_limit.secondary_window && <Metadata.Separator />}

              {usage.rate_limit.secondary_window && (
                <WindowMetadata
                  label={`${formatWindowLabel(usage.rate_limit.secondary_window.limit_window_seconds)} Limit`}
                  window={usage.rate_limit.secondary_window}
                />
              )}

              {usage.credits && (
                <>
                  <Metadata.Separator />
                  {usage.credits.unlimited ? (
                    <Metadata.Label
                      title="Credits"
                      icon={Icon.Coins}
                      text={{ value: "Unlimited", color: Color.Green }}
                    />
                  ) : usage.credits.has_credits ? (
                    <Metadata.Label title="Credits" icon={Icon.Coins} text={usage.credits.balance} />
                  ) : (
                    <Metadata.Label
                      title="Credits"
                      icon={Icon.Coins}
                      text={{ value: "Depleted", color: Color.Red }}
                    />
                  )}
                </>
              )}
            </>
          )}
        </Metadata>
      }
    />
  );
}

export default function ListAccounts(props: LaunchProps<{ launchContext: ListContext }>) {
  const highlightName = props.launchContext?.highlightProfile;

  const { data: profiles, isLoading, revalidate } = usePromise(listProfiles);
  const { data: activeAccountId, revalidate: revalidateActive } = usePromise(getActiveAccountId);

  const [rateLimits, setRateLimits] = useState<Record<string, RateLimitUsage | null>>({});
  const [fetchedKeys, setFetchedKeys] = useState<Set<string>>(new Set());

  // Fetch rate limits for all profiles in parallel as soon as profiles load
  useEffect(() => {
    if (!profiles || profiles.length === 0) return;

    profiles.forEach((profile) => {
      const key = profile.auth.tokens?.account_id || profile.email;
      if (fetchedKeys.has(key)) return;

      setFetchedKeys((prev) => new Set(prev).add(key));
      fetchRateLimits(profile.auth).then((result) => {
        setRateLimits((prev) => ({ ...prev, [key]: result }));
      });
    });
  }, [profiles]);

  function refreshProfile(profile: Profile) {
    const key = profile.auth.tokens?.account_id || profile.email;
    setRateLimits((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setFetchedKeys((prev) => {
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
    fetchRateLimits(profile.auth).then((result) => {
      setRateLimits((prev) => ({ ...prev, [key]: result }));
      setFetchedKeys((prev) => new Set(prev).add(key));
    });
  }

  async function handleSwitch(profile: Profile) {
    const toast = await showToast({ style: Toast.Style.Animated, title: "Switching account..." });
    try {
      await applyProfile(profile);
      toast.style = Toast.Style.Success;
      toast.title = `Switched to ${profile.name}`;
      revalidateActive();
      revalidate();
    } catch (error) {
      toast.style = Toast.Style.Failure;
      toast.title = "Failed to switch";
      toast.message = String(error);
    }
  }

  async function handleDelete(profile: Profile) {
    const confirmed = await confirmAlert({
      title: `Delete "${profile.name}"?`,
      message: "This removes the saved profile only — it won't affect the account itself.",
      primaryAction: { title: "Delete", style: Alert.ActionStyle.Destructive },
    });
    if (!confirmed) return;

    await deleteProfile(profile);
    await showToast({ style: Toast.Style.Success, title: `Deleted ${profile.name}` });
    revalidate();
  }

  const isActive = (profile: Profile) => profile.auth.tokens?.account_id === activeAccountId;
  const isHighlighted = (profile: Profile) => highlightName === profile.name;

  const getUsage = (profile: Profile): RateLimitUsage | null | undefined => {
    const key = profile.auth.tokens?.account_id || profile.email;
    return rateLimits[key];
  };

  // Split into active + others, with highlight always at top
  const active: Profile[] = [];
  const others: Profile[] = [];
  const sorted = profiles
    ? [...profiles].sort((a, b) => {
        if (isHighlighted(a) && !isHighlighted(b)) return -1;
        if (!isHighlighted(a) && isHighlighted(b)) return 1;
        return a.name.localeCompare(b.name);
      })
    : [];

  for (const p of sorted) {
    if (isActive(p)) active.push(p);
    else others.push(p);
  }

  function renderItem(profile: Profile) {
    const usage = getUsage(profile);
    const limitReached = usage?.rate_limit.limit_reached;
    const primary = usage?.rate_limit.primary_window;

    return (
      <List.Item
        key={profile.name}
        id={profile.name}
        icon={isActive(profile) ? { source: Icon.CheckCircle, tintColor: Color.Green } : Icon.Person}
        title={profile.name}
        accessories={[
          ...(limitReached ? [{ tag: { value: "Limited", color: Color.Red } }] : []),
          ...(primary && !limitReached
            ? [{ tag: { value: `${Math.round(primary.used_percent)}%`, color: usageColor(primary.used_percent) } }]
            : []),
        ]}
        detail={<ProfileDetail profile={profile} usage={usage} />}
        actions={
          <ActionPanel>
            <ActionPanel.Section>
              {!isActive(profile) && (
                <Action
                  title="Switch to This Account"
                  icon={Icon.ArrowRightCircle}
                  onAction={() => handleSwitch(profile)}
                />
              )}
              <Action
                title="Refresh Rate Limits"
                icon={Icon.ArrowClockwise}
                shortcut={{ modifiers: ["cmd"], key: "r" }}
                onAction={() => refreshProfile(profile)}
              />
            </ActionPanel.Section>
            <ActionPanel.Section>
              <Action
                title="Delete Profile"
                icon={Icon.Trash}
                style={Action.Style.Destructive}
                shortcut={{ modifiers: ["ctrl"], key: "x" }}
                onAction={() => handleDelete(profile)}
              />
            </ActionPanel.Section>
          </ActionPanel>
        }
      />
    );
  }

  return (
    <List
      isLoading={isLoading}
      isShowingDetail
      searchBarPlaceholder="Search accounts..."
    >
      {sorted.length === 0 && !isLoading ? (
        <List.EmptyView
          title="No Saved Accounts"
          description='Use "Import Current Codex Account" to save your first profile'
          icon={Icon.Person}
        />
      ) : (
        <>
          {active.length > 0 && (
            <List.Section title="Active" subtitle={active[0].email}>
              {active.map(renderItem)}
            </List.Section>
          )}
          {others.length > 0 && (
            <List.Section title="Other Accounts">
              {others.map(renderItem)}
            </List.Section>
          )}
        </>
      )}
    </List>
  );
}
