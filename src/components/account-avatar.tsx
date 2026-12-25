"use client";

import { useState, type ReactNode } from "react";

import { Avatar } from "@/components/ui/avatar";
import { DUKE_AVATAR_SRC } from "@/components/help/duke-avatar-data";
import { cn } from "@/lib/utils";

/**
 * Default profile photo for every CRM account holder / team member who
 * has not uploaded their own photo or logo: the Duke character.
 * An uploaded photo always overrides it; removing the upload (or a
 * broken uploaded URL) falls back to Duke instead of name initials.
 * Customer/contact avatars deliberately keep initials — this component
 * is only for account/member identity.
 */
// Embedded data URI (same Duke as the floating assistant): ships in
// the bundle, no separate public asset to deploy.
export const DUKE_DEFAULT_AVATAR_SRC = DUKE_AVATAR_SRC;

interface AccountAvatarProps {
  /** Uploaded photo/logo URL. Null/undefined/empty → Duke default. */
  src?: string | null;
  alt?: string;
  className?: string;
  size?: "default" | "sm" | "lg";
  /** e.g. an AvatarBadge presence dot, rendered inside the avatar. */
  children?: ReactNode;
}

export function AccountAvatar({
  src,
  alt = "",
  className,
  size,
  children,
}: AccountAvatarProps) {
  const uploaded = src?.trim() ? src : null;
  // Remember which URL failed so a later valid upload still shows.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showDuke = !uploaded || failedSrc === uploaded;

  return (
    <Avatar className={className} size={size}>
      {/* Plain img (not the base-ui AvatarImage, which renders nothing
          until load): the right photo is in the first paint, and a
          broken uploaded URL swaps straight to Duke. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={showDuke ? DUKE_DEFAULT_AVATAR_SRC : uploaded}
        alt={alt}
        onError={() => {
          if (uploaded && failedSrc !== uploaded) setFailedSrc(uploaded);
        }}
        className={cn(
          "aspect-square size-full rounded-full object-cover",
          // Duke is a tall character; keep his face in the round crop.
          showDuke && "object-[center_18%]",
        )}
      />
      {children}
    </Avatar>
  );
}
