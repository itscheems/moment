import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render as renderRaw,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

import type { ReactElement } from "react";
import defaultAvatarUrl from "../../assets/default-avatar.png";
import type { PublicPost, SiteIdentity } from "../../api/public";
import { mediaPreviewUrl } from "../../api/mediaUrls";
import { MentionProvider } from "../../app/mentions";
import { makeAccountLimits } from "../../test/accountFixtures";
import { NavigationProvider } from "../../app/navigation";
import { FeedbackProvider } from "../../components/Feedback";
import { toast } from "sonner";
import { SessionProvider, useSession } from "../auth/SessionProvider";
import { PostPresentation } from "./PostPresentation";
import { LikeProvider } from "../notifications/LikeAction";
import contentCss from "../../components/content/notion.scss?inline";
import postCss from "./PostPresentation.module.css?inline";

afterEach(async () => {
  cleanup();
  toast.dismiss();
  await act(async () => {
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => resolve()),
    );
  });
  vi.unstubAllGlobals();
  window.history.replaceState({}, "", "/");
  Object.defineProperty(window, "scrollY", {
    configurable: true,
    value: 0,
  });
});

const site: SiteIdentity = {
  profileUserId: "00000000000000000000000000000000",
  username: "owner",
  displayName: "Moment",
  title: "乔乔的 Moment",
  bio: "一些正在发生的事",
  timezone: "Asia/Shanghai",
  publicBaseUrl: null,
  avatarMediaId: null,
  coverMediaId: null,
  pinnedPostId: null,
  commentsEnabled: true,
  instanceId: null,
  instanceInitializedAt: null,
};

const memberIdentity = {
  userId: "1".repeat(32),
  username: "aming",
  displayName: "阿明",
  bio: "",
  avatarMediaId: null,
  coverMediaId: null,
  profileUrl: "/aming",
};
let previewIdentities = [site, memberIdentity];
beforeEach(() => {
  previewIdentities = [site, memberIdentity];
});
function render(element: ReactElement) {
  return renderRaw(
    <MentionProvider identities={previewIdentities}>{element}</MentionProvider>,
  );
}
function accountSessionResponse() {
  return new Response(
    JSON.stringify({
      data: {
        preferences: { ui_locale: null },
        csrf_token: "csrf-pin",
        expires_at: "2999-08-11T01:00:00.000Z",
        account: {
          user_id: site.profileUserId,
          username: site.username,
          display_name: site.displayName,
          bio: site.bio,
          avatar_media_id: null,
          cover_media_id: null,
          role: "admin",
          status: "active",
          username_chosen: true,
          profile_url: "/owner",
        },
        limits: makeAccountLimits(),
      },
      meta: { request_id: "account" },
    }),
    { headers: { "Content-Type": "application/json" } },
  );
}

function makePost(
  contentMd: string,
  contentHtml: string,
  commentCount = 0,
): PublicPost {
  return {
    id: "01K2ABCDEF0123456789ABCDE0",
    kind: "moment",
    contentMd,
    author: {
      userId: site.profileUserId,
      username: site.username,
      displayName: site.displayName,
      avatarMediaId: site.avatarMediaId,
      profileUrl: "/owner",
    },
    article: null,
    contentHtml,
    createdAt: "2026-08-10T01:00:00.000Z",
    updatedAt: "2026-08-10T01:00:00.000Z",
    publishedAt: "2026-08-10T01:00:00.000Z",
    repostedAt: null,
    visibility: "everyone",
    timelineItemKind: "original",
    commentCount,
    media: [],
    linkCards: [],
  };
}

function SessionStateProbe() {
  return <output data-testid="session-state">{useSession().state}</output>;
}

describe("shared post presentation", () => {
  it.each([
    [false, false],
    [true, false],
    [false, true],
  ])(
    "keeps the four action slots identical for guests and members (detail=%s, comment=%s)",
    async (detail, isComment) => {
      const post = {
        ...makePost("Action layout", "<p>Action layout</p>", 2),
        id: "01ARZ3NDEKTSV4RRFFQ69G5FAV",
        ...(isComment ? { commentPostId: "01ARZ3NDEKTSV4RRFFQ69G5FAW" } : {}),
      };
      for (const signedIn of [false, true]) {
        window.history.replaceState({}, "", `/m/${post.id}`);
        window.sessionStorage.clear();
        const fetcher = vi.fn<typeof fetch>(
          async (input: RequestInfo | URL) => {
            const url = String(input);
            if (url.startsWith("/api/v1/likes?"))
              return new Response(
                JSON.stringify({
                  data: { [post.id]: { like_count: 3, liked_by_me: false } },
                  meta: { request_id: "likes" },
                }),
                { headers: { "Content-Type": "application/json" } },
              );
            if (url === "/api/v1/account/session" && signedIn)
              return accountSessionResponse();
            return new Response(
              JSON.stringify({
                error: {
                  code: "UNAUTHORIZED",
                  message: "sign in",
                  details: {},
                },
              }),
              { status: 401, headers: { "Content-Type": "application/json" } },
            );
          },
        );
        vi.stubGlobal("fetch", fetcher);
        const view = render(
          <NavigationProvider>
            <SessionProvider>
              <SessionStateProbe />
              <LikeProvider scope={signedIn ? "member" : "guest"}>
                <PostPresentation
                  post={post}
                  site={site}
                  detail={detail}
                  timelineDensity={!detail}
                  canPublish={signedIn}
                  onReply={() => {}}
                />
              </LikeProvider>
            </SessionProvider>
          </NavigationProvider>,
        );
        await waitFor(() =>
          expect(screen.getByTestId("session-state")).toHaveTextContent(
            signedIn ? "signed-in" : "guest",
          ),
        );
        const row = view.container.querySelector<HTMLElement>(
          "[data-post-actions]",
        )!;
        expect(
          [...row.querySelectorAll("[data-post-action]")].map((button) =>
            button.getAttribute("data-post-action"),
          ),
        ).toEqual(["reply", "repost", "like", "share"]);
        expect(
          within(row).queryByRole("button", { name: /收藏/ }),
        ).not.toBeInTheDocument();
        await waitFor(() =>
          expect(
            row.querySelector('[data-post-action="like"]'),
          ).toHaveTextContent("3"),
        );
        if (!signedIn) {
          fireEvent.click(row.querySelector('[data-post-action="repost"]')!);
          expect(window.location.pathname).toBe("/login");
          expect(
            new URLSearchParams(window.location.search).get("return"),
          ).toBe(`/m/${post.id}`);
          expect(
            screen.queryByRole("menu", { name: "转发选项" }),
          ).not.toBeInTheDocument();
          expect(
            fetcher.mock.calls.some(
              (call) => call[1]?.method && call[1].method !== "GET",
            ),
          ).toBe(false);
        }
        view.unmount();
        window.sessionStorage.clear();
      }
    },
  );

  it("keeps the author's verification independent from the displayed site account", () => {
    render(
      <NavigationProvider>
        <PostPresentation
          post={makePost("Public note", "<p>Public note</p>")}
          site={{ ...site, profileUserId: "11d003f31a23262ea0f6cbe9857981a1" }}
        />
      </NavigationProvider>,
    );
    expect(screen.queryByRole("img", { name: "认证账号" })).toBeNull();
  });

  it("shows a quoted author's mark without assigning it to the outer author", () => {
    const post = makePost("Public note", "<p>Public note</p>");
    render(
      <NavigationProvider>
        <PostPresentation
          post={{
            ...post,
            quotedPost: {
              unavailable: false,
              id: "01K2ABCDEF0123456789ABCDE1",
              kind: "moment",
              article: null,
              contentMd: "Quoted note",
              contentHtml: "<p>Quoted note</p>",
              publishedAt: post.publishedAt,
              media: [],
              location: null,
              author: {
                userId: "11d003f31a23262ea0f6cbe9857981a1",
                username: "quoted_writer",
                displayName: "Quoted writer",
                avatarMediaId: null,
                profileUrl: "/quoted_writer",
              },
            },
          }}
          site={site}
        />
      </NavigationProvider>,
    );
    const badge = screen.getByRole("img", { name: "认证账号" });
    expect(badge.closest("strong")).toHaveTextContent("Quoted writer");
  });

  it("shows full ancestor content with the existing action menu and no Show more", () => {
    const html = Array.from(
      { length: 80 },
      (_, index) => `<p>对话节点正文 ${index}</p>`,
    ).join("");
    render(
      <NavigationProvider>
        <PostPresentation
          conversation
          connected
          post={makePost("完整正文", html)}
          site={site}
        />
      </NavigationProvider>,
    );
    expect(screen.getByText("对话节点正文 79")).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "显示更多" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "分享这条 Moment" }),
    ).toBeVisible();
    expect(
      screen.getByText("对话节点正文 79").closest("article"),
    ).toHaveAttribute("data-connected", "true");
  });
  it("keeps a legacy comment author unlinked in the shared detail renderer", () => {
    const post = makePost("旧留言", "<p>旧留言</p>");
    render(
      <NavigationProvider>
        <PostPresentation
          detail
          post={{
            ...post,
            author: {
              userId: null,
              username: null,
              displayName: "旧访客",
              avatarMediaId: null,
              profileUrl: null,
            },
          }}
          site={site}
        />
      </NavigationProvider>,
    );
    expect(screen.getByText("旧访客")).toBeVisible();
    expect(
      screen.queryByRole("link", { name: "旧访客" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("@")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "分享这条 Moment" }),
    ).toBeVisible();
  });
  it("lets the browser skip offscreen timeline rendering with a stable estimate", () => {
    expect(postCss).toMatch(
      /@supports\s*\(content-visibility:\s*auto\)[\s\S]*?\._post_[^}]+:not\(\._detail_[^)]+\)\s*\{[^}]*content-visibility:\s*auto;[^}]*contain-intrinsic-size:\s*auto 22rem;/,
    );
  });

  it("keeps the byline username free of hover and focus underlines", () => {
    expect(postCss).toMatch(
      /\._bylineIdentity_[\w-]+ \._usernameLink_[\w-]+:focus-visible\s*\{[^}]*text-decoration: none;/,
    );
  });

  it("applies compact text rhythm only to explicitly marked timeline lists", () => {
    const post = makePost("第一行\n\n第二行", "<p>第一行</p><p>第二行</p>");
    const { rerender } = render(
      <NavigationProvider>
        <PostPresentation post={post} site={site} />
      </NavigationProvider>,
    );

    expect(screen.getByRole("article").className).not.toContain(
      "timelineDensity",
    );

    rerender(
      <NavigationProvider>
        <PostPresentation post={post} site={site} timelineDensity />
      </NavigationProvider>,
    );
    expect(screen.getByRole("article").className).toContain("timelineDensity");

    rerender(
      <NavigationProvider>
        <PostPresentation detail post={post} site={site} timelineDensity />
      </NavigationProvider>,
    );
    expect(screen.getByRole("article").className).not.toContain(
      "timelineDensity",
    );
    expect(postCss).toMatch(
      /\._timelineDensity_[\w-]+ \._byline_[\w-]+,\s*\._timelineDensity_[\w-]+ \._markdown_[\w-]+\s*\{[^}]*font-family:\s*var\(--font-sans\);[^}]*font-feature-settings:\s*normal;[^}]*letter-spacing:\s*normal;[^}]*text-rendering:\s*auto;[^}]*-webkit-font-smoothing:\s*auto;/s,
    );
    expect(contentCss).toMatch(
      /\.tiptap\.ProseMirror\s*\{[^}]*white-space:\s*pre-wrap;/,
    );
    expect(postCss).toMatch(
      /\._timelineDensity_[\w-]+ \._postActions_[\w-]+\s*\{[^}]*margin-block-start:\s*0\.75rem;/,
    );
  });

  it("places repost attribution above an aligned avatar and byline row", () => {
    const reposted = {
      ...makePost("再次分享", "<p>再次分享</p>"),
      repostedAt: "2026-08-10T02:00:00.000Z",
      timelineItemKind: "repost" as const,
    };
    const { rerender } = render(
      <NavigationProvider>
        <PostPresentation post={reposted} site={site} />
      </NavigationProvider>,
    );

    const timelineLabel = screen.getByText("已转发").parentElement;
    const timelineArticle = timelineLabel?.closest("article");
    expect(timelineLabel?.parentElement).toBe(timelineArticle);
    expect(timelineArticle?.children.item(1)).toBe(timelineLabel);

    rerender(
      <NavigationProvider>
        <PostPresentation detail post={reposted} site={site} />
      </NavigationProvider>,
    );
    const detailLabel = screen.getByText("已转发").parentElement;
    const detailArticle = detailLabel?.closest("article");
    expect(detailLabel?.parentElement).toBe(detailArticle);
    expect(detailArticle?.firstElementChild).toBe(detailLabel);
    expect(postCss).toMatch(
      /\._repostedLabel_[^{]+\{[^}]*grid-column:\s*1\s*\/\s*-1;[^}]*grid-template-columns:\s*3rem\s+minmax\(0,\s*1fr\);/s,
    );
  });

  it("renders an article, which has no Markdown for the fold to measure", () => {
    const html = `<p>${"一段很长的文章正文。".repeat(70)}</p>`;
    render(
      <NavigationProvider>
        <PostPresentation
          now={new Date("2026-08-10T02:00:00.000Z")}
          post={{ ...makePost("", html), kind: "article", contentMd: null }}
          site={site}
        />
      </NavigationProvider>,
    );

    // Long enough to be folded had it been a moment. An article keeps its body
    // out of content_md, so there is nothing to measure and nothing to throw
    // on; it reads as short until articles get a timeline shape of their own.
    expect(screen.queryByRole("button", { name: "显示更多" })).toBeNull();
  });

  it("renders a quoted Moment as a nested interactive card", () => {
    render(
      <NavigationProvider>
        <PostPresentation
          post={{
            ...makePost("补充说明", "<p>补充说明</p>"),
            quotedPost: {
              unavailable: false,
              article: null,
              id: "01K2ABCDEF0123456789ABCDE9",
              kind: "moment",
              contentMd: "原始内容",
              contentHtml: "<p>原始内容</p>",
              publishedAt: "2026-08-09T01:00:00.000Z",
              media: [],
              location: null,
            },
          }}
          site={site}
        />
      </NavigationProvider>,
    );

    const quote = screen.getByRole("link", { name: "打开被引用的 Moment" });
    expect(quote).toHaveTextContent("原始内容");
    fireEvent.click(quote);
    expect(window.location.pathname).toBe("/m/01K2ABCDEF0123456789ABCDE9");
    expect(postCss).toContain("#f7f7f7");
    expect(postCss).toContain("#efefef");
    expect(postCss).toMatch(
      /\._quoteCard_[^{]+\{[^}]*background:\s*transparent;/s,
    );
    expect(postCss).toMatch(
      /@media \(hover: hover\)[\s\S]*?\._quoteCard_[^:]+:hover[\s\S]*?background:\s*var\(--quote-hover\);/,
    );
  });

  it("lets the quoted image button own Enter instead of navigating the quote wrapper", async () => {
    render(
      <NavigationProvider>
        <PostPresentation
          site={site}
          post={{
            ...makePost("附言", "<p>附言</p>"),
            quotedPost: {
              unavailable: false,
              article: null,
              id: "01K2ABCDEF0123456789ABCDE9",
              kind: "moment",
              contentMd: "照片",
              contentHtml: "<p>照片</p>",
              publishedAt: "2026-08-09T01:00:00.000Z",
              location: null,
              media: [
                {
                  mediaId: "01K2ABCDEF0123456789ABCDE6",
                  position: 0,
                  altText: "引用配图",
                  mimeType: "image/png",
                  width: 600,
                  height: 400,
                },
              ],
            },
          }}
        />
      </NavigationProvider>,
    );
    const thumbnail = screen.getByRole("button", { name: /打开第 1 张图片/ });
    thumbnail.focus();
    expect(fireEvent.keyDown(thumbnail, { key: "Enter", code: "Enter" })).toBe(
      true,
    );
    fireEvent.keyUp(thumbnail, { key: "Enter", code: "Enter" });
    expect(window.location.pathname).toBe("/");
    fireEvent.click(thumbnail);
    expect(
      screen.getByRole("dialog", { name: "图片 1 / 1" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "关闭图片预览" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(thumbnail).toHaveFocus());
  });

  it("opens a quoted comment at its own detail address", () => {
    render(
      <NavigationProvider>
        <PostPresentation
          post={{
            ...makePost("我的补充", "<p>我的补充</p>"),
            quotedPost: {
              unavailable: false,
              id: "01K2ABCDEF0123456789ABCDE1",
              commentPostId: "01K2ABCDEF0123456789ABCDE0",
              kind: "moment",
              article: null,
              contentMd: "引用评论",
              contentHtml: "<p>引用评论</p>",
              publishedAt: "2026-08-10T01:00:00Z",
              media: [],
              location: null,
            },
          }}
          site={site}
        />
      </NavigationProvider>,
    );
    const selection = vi.spyOn(window, "getSelection").mockReturnValue({
      toString: () => "引用评论",
    } as Selection);
    fireEvent.click(screen.getByRole("link", { name: "打开被引用的 Moment" }));
    expect(window.location.pathname).toBe("/");
    selection.mockRestore();
    fireEvent.click(screen.getByRole("link", { name: "打开被引用的 Moment" }));
    expect(window.location.pathname).toBe(
      "/m/01K2ABCDEF0123456789ABCDE0/comments/01K2ABCDEF0123456789ABCDE1",
    );
  });

  it("keeps a quote wrapper when its source is deleted", () => {
    render(
      <NavigationProvider>
        <PostPresentation
          post={{
            ...makePost("引用外层仍然存在", "<p>引用外层仍然存在</p>"),
            quotedPost: { unavailable: true },
          }}
          site={site}
        />
      </NavigationProvider>,
    );

    expect(screen.getByText("引用外层仍然存在")).toBeInTheDocument();
    expect(screen.getByText("此内容已不可用。")).toHaveAttribute(
      "role",
      "status",
    );
    expect(postCss).toMatch(
      /\._quoteUnavailable_[^{]+\{[^}]*background:\s*#efefef;/s,
    );
  });

  it("renders accepted HTML, absolute time, and a long-form timeline affordance", async () => {
    const longText = "一段很长的记忆。".repeat(70);
    render(
      <NavigationProvider>
        <PostPresentation
          now={new Date("2026-08-10T02:00:00.000Z")}
          post={makePost(longText, `<p>${longText}</p>`)}
          site={site}
        />
      </NavigationProvider>,
    );

    expect(screen.getByText(longText)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "显示更多" })).toHaveAttribute(
      "data-focus-key",
      "01K2ABCDEF0123456789ABCDE0:original:read-more",
    );
    const time = screen.getByRole("link", { name: "1小时前" });
    expect(time).not.toHaveAttribute("title");
    fireEvent.focus(time);
    expect(await screen.findByText("2026年8月10日 09:00")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "打开完整 Moment" }),
    ).toContainElement(document.querySelector('svg[data-icon="reply"]'));
    expect(screen.getByRole("link", { name: "@owner" })).toHaveAttribute(
      "href",
      "/owner",
    );
  });

  it("previews long Chinese prose and expands it inside the same timeline card", () => {
    const lead = "这是需要在时间流中先看到的开头。".repeat(3);
    const rest = "后续段落在展开前不应提前显示。".repeat(16);
    render(
      <NavigationProvider>
        <PostPresentation
          post={makePost(`${lead}\n\n${rest}`, `<p>${lead}</p><p>${rest}</p>`)}
          site={site}
          timelineDensity
        />
      </NavigationProvider>,
    );

    expect(screen.getByText(lead)).toBeInTheDocument();
    expect(screen.queryByText(rest)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "显示更多" }));
    expect(window.location.pathname).toBe("/");
    expect(screen.getByText(rest)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "显示更多" })).toBeNull();
  });

  it("keeps multiple complete paragraphs when they fit the short preview", () => {
    const first = "记录今天的散步和天气。".repeat(8);
    const second = "顺便记下沿途的小店。".repeat(3);
    const third = "后续补充一些细节和照片。".repeat(10);
    render(
      <NavigationProvider>
        <PostPresentation
          post={makePost(
            `${first}\n\n${second}\n\n${third}`,
            `<p>${first}</p><p>${second}</p><p>${third}</p>`,
          )}
          site={site}
          timelineDensity
        />
      </NavigationProvider>,
    );

    expect(screen.getByText(first)).toBeInTheDocument();
    expect(screen.getByText(second)).toBeInTheDocument();
    expect(screen.queryByText(third)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "显示更多" }));
    expect(screen.getByText(third)).toBeInTheDocument();
  });

  it("leaves ordinary short posts expanded regardless of line breaks", () => {
    const text = Array.from({ length: 10 }, (_, index) => `Line ${index}`).join(
      "\n",
    );
    render(
      <NavigationProvider>
        <PostPresentation
          post={makePost(text, `<p>${text.replaceAll("\n", "<br>")}</p>`)}
          site={site}
        />
      </NavigationProvider>,
    );

    expect(screen.queryByRole("button", { name: "显示更多" })).toBeNull();
    expect(screen.getByText(/Line 9/)).toBeInTheDocument();
  });

  it("does not fold a short rendered link because its Markdown URL is long", () => {
    const url = `https://example.com/${"segment".repeat(50)}`;
    render(
      <NavigationProvider>
        <PostPresentation
          post={makePost(`[read](${url})`, `<p><a href="${url}">read</a></p>`)}
          site={site}
        />
      </NavigationProvider>,
    );

    expect(screen.queryByRole("button", { name: "显示更多" })).toBeNull();
    expect(screen.getByRole("link", { name: "read" })).toHaveAttribute(
      "href",
      url,
    );
  });

  it("stacks the username below the display name in detail", () => {
    const onReply = vi.fn();
    render(
      <NavigationProvider>
        <PostPresentation
          detail
          onReply={onReply}
          post={makePost("# 标题", "<h1>标题</h1><p>完整正文</p>")}
          site={site}
        />
      </NavigationProvider>,
    );
    const username = screen.getByRole("link", { name: "@owner" });
    const byline = username.closest("header");
    expect(byline).toContainElement(
      screen.getByRole("link", { name: "Moment" }),
    );
    expect(byline).not.toContainElement(
      screen.queryByRole("link", { name: /前|刚刚|小时/ }),
    );
    expect(screen.getByRole("heading", { name: "标题" })).toBeInTheDocument();
    expect(screen.getByText("完整正文")).toBeInTheDocument();
    expect(screen.getByText("发布于").parentElement).toHaveTextContent("2026");
    fireEvent.click(screen.getByRole("button", { name: "回复这条 Moment" }));
    expect(onReply).toHaveBeenCalledTimes(1);
    const article = screen.getByText("完整正文").closest("article");
    const body = article?.querySelector("[class*='detailBody']");
    expect(body).toContainElement(screen.getByText("完整正文"));
    expect(body).not.toHaveAttribute("data-content-density");
    expect(
      screen.queryByRole("button", { name: "显示更多" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("条回复")).not.toBeInTheDocument();
    expect(postCss).toMatch(
      /\._detailByline_[^{]+\s+\._bylineIdentity_[^{]+\{[^}]*flex-direction:\s*column;/s,
    );
  });

  it("uses the local Chirp family throughout the detail post", () => {
    expect(postCss).toMatch(
      /\._detail_[\w-]+\s*\{[^}]*font-family:\s*var\(--font-sans\);[^}]*font-feature-settings:\s*normal;[^}]*letter-spacing:\s*normal;[^}]*text-rendering:\s*auto;[^}]*-webkit-font-smoothing:\s*auto;/s,
    );
  });

  it("keeps one detail contract for short and long reading", () => {
    const longText = "一段需要慢慢读完的长内容。".repeat(60);
    render(
      <NavigationProvider>
        <PostPresentation
          detail
          post={makePost(longText, `<p>${longText}</p>`)}
          site={site}
        />
      </NavigationProvider>,
    );

    const detailBody = screen
      .getByText(longText)
      .closest("[class*='detailBody']");
    expect(detailBody).not.toHaveAttribute("data-content-density");
    expect(postCss).toMatch(
      /\._detailByline_[\w-]+\s*\{[^}]*line-height:\s*1\.25rem/,
    );
    expect(postCss).toMatch(
      /\._detailByline_[\w-]+ \._bylineIdentity_[\w-]+\s*\{[^}]*gap:\s*0;/,
    );
    expect(postCss).toMatch(
      /\._detailBody_[\w-]+ \._markdown_[\w-]+\s*\{[^}]*margin-block-start:\s*var\(--space-3\);[^}]*overflow-wrap:\s*break-word;[^}]*font-size:\s*1\.0625rem;[^}]*font-weight:\s*400;[^}]*line-height:\s*1\.5rem;/s,
    );
    expect(postCss).toMatch(
      /\._publishedLine_[\w-]+\s*\{[^}]*margin:\s*var\(--space-4\) 0 0;[^}]*font-size:\s*0\.9375rem;[^}]*line-height:\s*1\.25rem;/s,
    );
    expect(postCss).toMatch(
      /\._detail_[\w-]+ \._usernameLink_[\w-]+\s*\{[^}]*font-feature-settings:\s*"ss01";/,
    );
    expect(postCss).toMatch(
      /\._detail_[\w-]+ \._publishedLine_[\w-]+,[\s\S]*?\._detail_[\w-]+ \._publishedLine_[\w-]+ :where\(span, time\)\s*\{[^}]*font-family:\s*var\(--font-sans\);[^}]*font-feature-settings:\s*normal;[^}]*letter-spacing:\s*normal;[^}]*text-rendering:\s*auto;/,
    );
    expect(postCss).toMatch(
      /\._detail_[\w-]+ \._postActions_[\w-]+\s*\{[^}]*min-block-size:\s*3rem;[^}]*border-block-start:\s*1px solid var\(--border-subtle\);[^}]*margin-block-start:\s*var\(--space-4\);[^}]*padding-inline:\s*var\(--space-1\);/s,
    );
    expect(postCss).toMatch(
      /\._detail_[\w-]+ \._replyAction_[\w-]+\s*\{[^}]*margin-inline-start:\s*0;/,
    );
    expect(postCss).not.toMatch(/\._detailLong_[\w-]+/);
    expect(postCss).not.toContain("data-content-density");
    const mobileRules = postCss
      .split("@media (max-width: 719px)")[1]
      ?.split("@media (prefers-reduced-motion")[0];
    expect(mobileRules).toBeDefined();
    expect(mobileRules).not.toMatch(
      /\._detailBody_[\w-]+ \._markdown_[\w-]+\s*\{[^}]*font-size:/,
    );
  });

  it("keeps the selected place name primary and discloses its address on focus or press", async () => {
    render(
      <NavigationProvider>
        <PostPresentation
          post={{
            ...makePost("带地点", "<p>带地点</p>"),
            location: {
              name: "静安寺",
              displayName: "静安寺，静安区，上海市，中国",
            },
          }}
          site={site}
        />
      </NavigationProvider>,
    );

    const location = screen.getByRole("button", {
      name: "地点：静安寺。查看详细地址",
    });
    expect(location).toHaveTextContent("静安寺");
    expect(location).not.toHaveTextContent("静安区");
    expect(location).not.toHaveAttribute("title");

    fireEvent.click(location);
    await waitFor(() =>
      expect(screen.getByText("静安寺，静安区，上海市，中国")).toBeVisible(),
    );
  });

  it("keeps manual locations compact when the name is already the full label", () => {
    render(
      <NavigationProvider>
        <PostPresentation
          post={{
            ...makePost("手动地点", "<p>手动地点</p>"),
            location: { name: "书房", displayName: "书房" },
          }}
          site={site}
        />
      </NavigationProvider>,
    );

    expect(screen.getByLabelText("地点：书房")).toHaveTextContent("书房");
    expect(
      screen.queryByRole("button", { name: /地点：书房/ }),
    ).not.toBeInTheDocument();
  });

  it("shows reply counts only when they are non-zero", () => {
    const { rerender } = render(
      <NavigationProvider>
        <PostPresentation
          post={makePost("有回复", "<p>有回复</p>", 3)}
          site={site}
        />
      </NavigationProvider>,
    );
    const timelineAction = screen.getByRole("link", {
      name: "打开完整 Moment，3 条回复",
    });
    expect(timelineAction).toHaveTextContent("3");

    rerender(
      <NavigationProvider>
        <PostPresentation
          detail
          post={makePost("有回复", "<p>有回复</p>", 3)}
          site={site}
        />
      </NavigationProvider>,
    );
    expect(screen.getByRole("link", { name: "3条回复" })).toHaveAttribute(
      "href",
      "#comments",
    );
    expect(
      screen.getByRole("button", {
        name: "回复这条 Moment，3 条回复",
      }),
    ).toHaveTextContent("3");
  });

  it("marks a hidden post after the time in lists and on the published line in detail", () => {
    const { rerender } = render(
      <NavigationProvider>
        <PostPresentation post={makePost("公开", "<p>公开</p>")} site={site} />
      </NavigationProvider>,
    );
    expect(
      screen.queryByRole("img", { name: "仅自己可见" }),
    ).not.toBeInTheDocument();

    const hiddenPost = {
      ...makePost("藏起来", "<p>藏起来</p>"),
      visibility: "only_me" as const,
    };
    rerender(
      <NavigationProvider>
        <PostPresentation post={hiddenPost} site={site} />
      </NavigationProvider>,
    );
    const mark = screen.getByRole("img", { name: "仅自己可见" });
    expect(mark.querySelector("svg")).toHaveAttribute(
      "data-icon",
      "audience-only-me",
    );
    // Name, handle, time, then the lock: it follows the metadata, not the
    // name, so the identity block never has to make room for it.
    expect(
      mark.previousElementSibling?.querySelector("[data-focus-key]"),
    ).toHaveAttribute(
      "data-focus-key",
      expect.stringMatching(/:relative-time$/),
    );

    rerender(
      <NavigationProvider>
        <PostPresentation detail post={hiddenPost} site={site} />
      </NavigationProvider>,
    );
    // The detail byline stacks name over handle; the lock stays out of it and
    // rides on the "published at" line with its label instead.
    expect(
      screen.queryByRole("img", { name: "仅自己可见" }),
    ).not.toBeInTheDocument();
    const published = screen.getByText("发布于").parentElement!;
    expect(published).toHaveTextContent("仅自己可见");
    expect(published.querySelector("svg")).toHaveAttribute(
      "data-icon",
      "audience-only-me",
    );
    expect(
      screen
        .getByText("Moment")
        .closest("header")!
        .querySelector("svg[data-icon='audience-only-me']"),
    ).toBeNull();
  });

  it("keeps the author repost state and count visible in detail", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => accountSessionResponse()),
    );
    window.sessionStorage.setItem(
      "moment.auth.session.v2",
      JSON.stringify({
        csrf_token: "csrf-detail-repost",
        expires_at: "2999-08-11T01:00:00.000Z",
      }),
    );

    render(
      <FeedbackProvider>
        <SessionProvider>
          <NavigationProvider>
            <PostPresentation
              detail
              canPublish
              post={{
                ...makePost("已转发", "<p>已转发</p>"),
                repostedAt: "2026-08-10T02:00:00.000Z",
              }}
              site={site}
            />
          </NavigationProvider>
        </SessionProvider>
      </FeedbackProvider>,
    );

    const repost = await screen.findByRole("button", {
      name: "转发这条 Moment",
    });
    expect(repost).toHaveAttribute("aria-pressed", "true");
    expect(within(repost).getByText("1")).toHaveAttribute("data-repost-count");
    window.sessionStorage.removeItem("moment.auth.session.v2");
  });

  it("optically aligns the reply glyph without shrinking its hit target", () => {
    render(
      <NavigationProvider>
        <PostPresentation
          onReply={() => undefined}
          post={makePost("对齐回复动作", "<p>对齐回复动作</p>")}
          site={site}
        />
      </NavigationProvider>,
    );

    const reply = screen.getByRole("button", { name: "回复这条 Moment" });
    expect(reply.className).toContain("replyAction");
    expect(postCss).toMatch(
      /\._replyAction_[\w-]+\s*\{[^}]*margin-inline-start: calc\(0px - var\(--space-3\)\)/,
    );
    expect(postCss).toMatch(
      /\._postAction_[\w-]+\s*\{[^}]*inline-size: var\(--post-edge-action-size\)[^}]*block-size: var\(--post-edge-action-size\)/,
    );
    expect(postCss).toMatch(
      /\._postAction_[\w-]+ svg\s*\{[^}]*inline-size:\s*1\.171875rem;[^}]*block-size:\s*1\.171875rem;/s,
    );
  });

  it("opens the detail from the post surface without hijacking post actions", () => {
    window.scrollTo = vi.fn();
    render(
      <NavigationProvider>
        <PostPresentation
          post={makePost("整行可打开", "<p>整行可打开</p>")}
          site={site}
        />
      </NavigationProvider>,
    );

    fireEvent.click(screen.getByText("整行可打开"));
    expect(window.location.pathname).toBe("/m/01K2ABCDEF0123456789ABCDE0");
  });

  it("exposes a native keyboard detail link before the card actions", () => {
    render(
      <NavigationProvider>
        <PostPresentation
          post={makePost("键盘打开", "<p>键盘打开</p>")}
          site={site}
        />
      </NavigationProvider>,
    );

    const link = screen.getByRole("link", { name: "打开这条 Moment 详情" });
    expect(link).toHaveAttribute("href", "/m/01K2ABCDEF0123456789ABCDE0");
    expect(link).toHaveAttribute(
      "data-focus-key",
      "01K2ABCDEF0123456789ABCDE0:original:surface-link",
    );
    link.focus();
    expect(link).toHaveFocus();
    fireEvent.click(link);
    expect(window.location.pathname).toBe("/m/01K2ABCDEF0123456789ABCDE0");
  });

  it("keeps every share action inside the portal without navigating the card", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const share = vi.fn().mockResolvedValue(undefined);
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    vi.stubGlobal(
      "navigator",
      Object.assign(Object.create(window.navigator), {
        clipboard: { writeText },
        share,
      }),
    );
    Object.defineProperty(window, "scrollY", {
      configurable: true,
      value: 420,
    });
    render(
      <FeedbackProvider>
        <NavigationProvider>
          <PostPresentation
            post={makePost("可分享", "<p>可分享</p>")}
            site={{ ...site, publicBaseUrl: "https://moment.example" }}
          />
        </NavigationProvider>
      </FeedbackProvider>,
    );

    const trigger = screen.getByRole("button", { name: "分享这条 Moment" });
    trigger.focus();
    fireEvent.click(trigger);
    fireEvent.click(await screen.findByRole("menuitem", { name: "复制链接" }));

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(
        "https://moment.example/m/01K2ABCDEF0123456789ABCDE0",
      );
    });
    const toasts = within(screen.getByRole("region", { name: /操作反馈/ }));
    expect(await toasts.findByText("链接已复制")).toBeVisible();
    expect(window.location.pathname).toBe("/");
    expect(window.scrollY).toBe(420);
    await waitFor(() => expect(trigger).toHaveFocus());

    fireEvent.click(trigger);
    fireEvent.click(await screen.findByRole("menuitem", { name: "系统分享" }));
    await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
    expect(window.location.pathname).toBe("/");
    expect(window.scrollY).toBe(420);
    await waitFor(() => expect(trigger).toHaveFocus());

    fireEvent.click(trigger);
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "在新标签页打开" }),
    );
    expect(open).toHaveBeenCalledWith(
      "https://moment.example/m/01K2ABCDEF0123456789ABCDE0",
      "_blank",
      "noopener,noreferrer",
    );
    expect(window.location.pathname).toBe("/");
    expect(window.scrollY).toBe(420);
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  // A dialog is portalled under the body but stays a descendant of this card in
  // the React tree, so what it is clicked on arrives at the card's own click
  // handler. Dismissing the share preview used to open the Moment underneath it,
  // which is the one thing somebody closing a preview is not asking for.
  it("dismisses the share preview without opening the Moment", async () => {
    render(
      <FeedbackProvider>
        <NavigationProvider>
          <PostPresentation
            post={makePost("可分享", "<p>可分享</p>")}
            site={site}
          />
        </NavigationProvider>
      </FeedbackProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "分享这条 Moment" }));
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "生成分享图片" }),
    );
    const popup = await screen.findByRole("dialog", { name: "分享图片" });

    // The viewport covers the window and sits above the backdrop, so a click
    // "outside the popup" is a click on it.
    const viewport = popup.parentElement;
    expect(viewport).not.toBeNull();
    fireEvent.click(viewport as HTMLElement);

    expect(window.location.pathname).toBe("/");
    await waitFor(() => expect(popup).not.toBeInTheDocument());
    expect(window.location.pathname).toBe("/");
  });

  it("keeps a detail share menu on the content side of its trigger", async () => {
    render(
      <NavigationProvider>
        <PostPresentation
          detail
          post={makePost("分享详情", "<p>分享详情</p>")}
          site={site}
        />
      </NavigationProvider>,
    );

    const trigger = screen.getByRole("button", { name: "分享这条 Moment" });
    expect(trigger.querySelector('svg[data-icon="share"]')).toBeInTheDocument();
    fireEvent.click(trigger);

    const menu = await screen.findByRole("menu", { hidden: true });
    expect(menu.parentElement).toHaveAttribute("data-align", "start");
  });

  it("opens the site profile preview from the author identity", async () => {
    const ownerSite = {
      ...site,
      coverMediaId: "01K2ABCDEF0123456789ABCDE8",
    };
    previewIdentities = [ownerSite, memberIdentity];
    render(
      <NavigationProvider>
        <PostPresentation
          post={{
            ...makePost("查看作者", "<p>查看作者</p>"),
            author: {
              userId: site.profileUserId,
              username: site.username,
              displayName: site.displayName,
              avatarMediaId: site.avatarMediaId,
              profileUrl: "/owner",
            },
          }}
          site={ownerSite}
        />
      </NavigationProvider>,
    );

    fireEvent.focus(
      screen.getByRole("link", {
        name: "查看 Moment 的个人资料",
      }),
    );

    expect(
      await screen.findByRole("heading", { name: "Moment" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("一些正在发生的事")).toBeInTheDocument();
    const preview = screen
      .getByRole("heading", { name: "Moment" })
      .closest('[class*="identityCard"]');
    expect(preview?.querySelector("img")).toHaveAttribute(
      "src",
      mediaPreviewUrl(ownerSite.coverMediaId),
    );
    const avatarLinks = screen.getAllByRole("link", {
      name: "查看 Moment 的个人资料",
    });
    expect(avatarLinks).toHaveLength(2);
    avatarLinks.forEach((link) =>
      expect(link).toHaveAttribute("href", "/owner"),
    );
    expect(
      within(screen.getByRole("heading", { name: "Moment" })).getByRole(
        "link",
        { name: "Moment" },
      ),
    ).toHaveAttribute("href", "/owner");
    expect(
      screen.queryByRole("link", { name: "查看个人资料" }),
    ).not.toBeInTheDocument();
  });

  it("keeps owner profile details out of another author's preview", async () => {
    render(
      <NavigationProvider>
        <PostPresentation
          post={{
            ...makePost("另一位作者", "<p>另一位作者</p>"),
            author: {
              userId: "11111111111111111111111111111111",
              username: "aming",
              displayName: "阿明",
              avatarMediaId: null,
              profileUrl: "/aming",
            },
          }}
          site={{ ...site, coverMediaId: "01K2ABCDEF0123456789ABCDE8" }}
        />
      </NavigationProvider>,
    );

    fireEvent.focus(screen.getByRole("link", { name: "查看 阿明 的个人资料" }));
    const preview = (
      await screen.findByRole("heading", { name: "阿明" })
    ).closest('[class*="identityCard"]');
    expect(screen.queryByText(site.bio)).not.toBeInTheDocument();
    expect(preview?.querySelector("img")).toHaveAttribute(
      "src",
      defaultAvatarUrl,
    );
    expect(
      within(preview as HTMLElement).getByText("@aming"),
    ).toBeInTheDocument();
    expect(
      within(preview as HTMLElement).getByRole("link", { name: "阿明" }),
    ).toHaveAttribute("href", "/aming");
  });

  it("opens the same site profile preview from the author display name", async () => {
    render(
      <NavigationProvider>
        <PostPresentation
          post={makePost("查看作者昵称", "<p>查看作者昵称</p>")}
          site={site}
        />
      </NavigationProvider>,
    );

    fireEvent.focus(screen.getByRole("link", { name: "Moment" }));

    const previewHeading = await screen.findByRole("heading", {
      name: "Moment",
    });
    const previewBody = previewHeading.parentElement;
    expect(previewBody).not.toBeNull();
    expect(within(previewBody!).getByText("@owner")).toBeInTheDocument();
    expect(
      within(previewBody!).getByText("一些正在发生的事"),
    ).toBeInTheDocument();
  });

  it.each([
    ["avatar", "查看 Moment 的个人资料"],
    ["display name", "Moment"],
  ])(
    "unmounts the site profile preview before navigating from its %s",
    async (_surface, accessibleName) => {
      render(
        <NavigationProvider>
          <PostPresentation
            post={makePost("打开作者主页", "<p>打开作者主页</p>")}
            site={site}
          />
        </NavigationProvider>,
      );

      fireEvent.focus(
        screen.getByRole("link", { name: "查看 Moment 的个人资料" }),
      );
      const previewHeading = await screen.findByRole("heading", {
        name: "Moment",
      });
      const previewBody = previewHeading.parentElement;
      expect(previewBody).not.toBeNull();

      fireEvent.click(
        within(previewBody!).getByRole("link", { name: accessibleName }),
      );

      expect(window.location.pathname).toBe("/owner");
      expect(
        screen.queryByRole("heading", { name: "Moment" }),
      ).not.toBeInTheDocument();

      fireEvent.focus(
        screen.getByRole("link", { name: "查看 Moment 的个人资料" }),
      );
      expect(
        await screen.findByRole("heading", { name: "Moment" }),
      ).toBeInTheDocument();
    },
  );

  it("confirms and publishes a singleton profile pin from the owner menu", async () => {
    window.sessionStorage.setItem(
      "moment.auth.session.v2",
      JSON.stringify({
        csrf_token: "csrf-pin",
        expires_at: "2999-08-11T01:00:00.000Z",
      }),
    );
    const requests: Array<{ url: string; method: string }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === "/api/v1/account/session") return accountSessionResponse();
        requests.push({ url, method: init?.method ?? "GET" });
        if (url === "/api/v1/status") {
          return new Response(
            JSON.stringify({
              data: {
                initialized: true,
                password_enabled: false,
                session_epoch: 1,
                initialized_at: "2026-08-01T00:00:00Z",
              },
              meta: { request_id: "req_status" },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (
          url === "/api/v1/posts/01K2ABCDEF0123456789ABCDE0/pin" &&
          init?.method === "PUT"
        ) {
          return new Response(
            JSON.stringify({
              data: {
                profile_user_id: site.profileUserId,
                username: site.username,
                display_name: site.displayName,
                title: site.title,
                bio: site.bio,
                timezone: site.timezone,
                public_base_url: null,
                avatar_media_id: null,
                cover_media_id: null,
                pinned_post_id: "01K2ABCDEF0123456789ABCDE0",
                comments_enabled: true,
              },
              meta: { request_id: "req_pin" },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response("{}", { status: 404 });
      }),
    );
    const onSiteChanged = vi.fn();
    render(
      <FeedbackProvider>
        <SessionProvider>
          <NavigationProvider>
            <PostPresentation
              onSiteChanged={onSiteChanged}
              canPublish
              post={makePost("可置顶", "<p>可置顶</p>")}
              site={site}
            />
          </NavigationProvider>
        </SessionProvider>
      </FeedbackProvider>,
    );

    fireEvent.click(await screen.findByRole("button", { name: "更多操作" }));
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "置顶到个人资料" }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: "置顶这段 Moment？" }),
      ).toBeVisible(),
    );
    fireEvent.click(screen.getByRole("button", { name: "置顶" }));

    await waitFor(() => expect(onSiteChanged).toHaveBeenCalledTimes(1));
    expect(onSiteChanged.mock.calls[0]?.[0]).toMatchObject({
      pinnedPostId: "01K2ABCDEF0123456789ABCDE0",
    });
    expect(requests).toContainEqual({
      url: "/api/v1/posts/01K2ABCDEF0123456789ABCDE0/pin",
      method: "PUT",
    });
    expect(screen.getByText("已置顶到个人资料")).toBeInTheDocument();
    window.sessionStorage.removeItem("moment.auth.session.v2");
  });

  it("reposts from the owner toolbar and exposes the persisted count", async () => {
    window.sessionStorage.setItem(
      "moment.auth.session.v2",
      JSON.stringify({
        csrf_token: "csrf-repost",
        expires_at: "2999-08-11T01:00:00.000Z",
      }),
    );
    const requests: Array<{ url: string; method: string }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === "/api/v1/account/session") return accountSessionResponse();
        requests.push({ url, method: init?.method ?? "GET" });
        if (url === "/api/v1/status") {
          return new Response(
            JSON.stringify({
              data: {
                initialized: true,
                password_enabled: false,
                session_epoch: 1,
                initialized_at: "2026-08-01T00:00:00Z",
              },
              meta: { request_id: "req_status" },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (
          url === "/api/v1/posts/01K2ABCDEF0123456789ABCDE0/repost" &&
          init?.method === "PUT"
        ) {
          return new Response(
            JSON.stringify({
              data: {
                id: "01K2ABCDEF0123456789ABCDE0",
                kind: "moment",
                content_md: "可转发",
                article: null,
                content_html: "<p>可转发</p>",
                created_at: "2026-08-10T01:00:00.000Z",
                updated_at: "2026-08-10T02:00:00.000Z",
                published_at: "2026-08-10T01:00:00.000Z",
                reposted_at: "2026-08-10T02:00:00.000Z",
                visibility: "everyone",
                timeline_item_kind: "original",
                quoted_post: null,
                comment_count: 0,
                media: [],
                link_cards: [],
              },
              meta: { request_id: "req_repost" },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response("{}", { status: 404 });
      }),
    );

    render(
      <FeedbackProvider>
        <SessionProvider>
          <NavigationProvider>
            <PostPresentation
              canPublish
              post={makePost("可转发", "<p>可转发</p>")}
              site={site}
            />
          </NavigationProvider>
        </SessionProvider>
      </FeedbackProvider>,
    );

    const repost = await screen.findByRole("button", {
      name: "转发这条 Moment",
    });
    await act(async () => {
      repost.focus();
    });
    expect(repost).toHaveFocus();
    await act(async () => {
      fireEvent.keyDown(repost, { key: "ArrowDown", code: "ArrowDown" });
      fireEvent.keyUp(repost, { key: "ArrowDown", code: "ArrowDown" });
    });
    await waitFor(() =>
      expect(repost).toHaveAttribute("aria-expanded", "true"),
    );
    const menu = await screen.findByRole("menu", { name: "转发这条 Moment" });
    fireEvent.click(within(menu).getByRole("menuitem", { name: "转发" }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "转发这条 Moment" }),
      ).toHaveAttribute("aria-pressed", "true"),
    );
    expect(
      within(screen.getByRole("button", { name: "转发这条 Moment" })).getByText(
        "1",
      ),
    ).toHaveAttribute("data-repost-count");
    expect(requests).toContainEqual({
      url: "/api/v1/posts/01K2ABCDEF0123456789ABCDE0/repost",
      method: "PUT",
    });
    expect(screen.getByText("已转发到时间流顶部")).toBeInTheDocument();
    expect(postCss).toContain("#07ba7c");
    expect(postCss).toContain("#e3f1eb");
    fireEvent.click(screen.getByRole("button", { name: "转发这条 Moment" }));
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "引用 Moment" }),
    );
    expect(window.location.pathname).toBe("/compose");
    expect(new URLSearchParams(window.location.search).get("quote")).toBe(
      "01K2ABCDEF0123456789ABCDE0",
    );
    window.sessionStorage.removeItem("moment.auth.session.v2");
  });
});
