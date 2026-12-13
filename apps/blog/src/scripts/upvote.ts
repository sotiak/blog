type UpvoteResponse = {
  upvotes: number;
};

const requestUpvotes = async (
  url: string,
  errorMessage: string,
  init?: RequestInit,
): Promise<UpvoteResponse> => {
  const response = await fetch(url, init);

  if (!response.ok) {
    throw new Error(errorMessage);
  }

  return (await response.json()) as UpvoteResponse;
};

class UpvoteButton extends HTMLElement {
  private initialized = false;
  private isSubmitting = false;
  private loading = false;
  private loaded = false;

  private get button(): HTMLButtonElement | null {
    return this.shadowRoot?.querySelector("button") ?? null;
  }

  private get count(): HTMLSpanElement | null {
    return this.shadowRoot?.querySelector(".count") ?? null;
  }

  private get status(): HTMLSpanElement | null {
    return this.shadowRoot?.querySelector(".status") ?? null;
  }

  connectedCallback() {
    this.initialize();
    // Astro can upgrade the element before its declarative shadow root is
    // attached during a client-side navigation.
    queueMicrotask(() => this.initialize());
  }

  initialize() {
    if (this.initialized) return;
    const button = this.button;
    if (!button) return;

    this.initialized = true;
    button.addEventListener("click", this.handleClick);
    void this.loadUpvotes();
  }

  private setPending(isPending: boolean) {
    const button = this.button;
    if (!button) return;

    button.disabled = isPending;
    button.setAttribute("aria-busy", String(isPending));
  }

  private handleClick = async () => {
    const postId = this.dataset.postId;
    const count = this.count;
    const status = this.status;

    if (!postId || !count || this.isSubmitting) return;

    this.isSubmitting = true;
    this.setPending(true);
    if (status) status.textContent = "Submitting upvote…";

    try {
      const updated = await requestUpvotes(
        "/api/upvote",
        "Failed to update upvote",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ post_id: postId }),
        },
      );

      count.textContent = String(updated.upvotes);
      if (status) status.textContent = "Upvote submitted";
    } catch (error) {
      console.error(error);
      if (status) status.textContent = "Upvote failed. Please try again later.";
    } finally {
      this.isSubmitting = false;
      this.setPending(false);
    }
  };

  private async loadUpvotes() {
    if (this.loading || this.loaded) return;

    const postId = this.dataset.postId;
    const count = this.count;
    const status = this.status;

    if (!postId || !count) return;

    this.loading = true;
    try {
      const data = await requestUpvotes(
        `/api/upvote?post_id=${postId}`,
        "Failed to GET upvote count",
      );
      count.textContent = String(data.upvotes);
      this.loaded = true;
    } catch (error) {
      console.error(error);
      if (status) status.textContent = "Unable to load upvote count.";
    } finally {
      this.loading = false;
    }
  }
}

if (!customElements.get("upvote-button")) {
  customElements.define("upvote-button", UpvoteButton);
}

const initializeUpvotes = () => {
  document.querySelectorAll("upvote-button").forEach((element) => {
    if (element instanceof UpvoteButton) element.initialize();
  });
};

document.addEventListener("astro:page-load", initializeUpvotes);
