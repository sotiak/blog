import { actions } from "astro:actions";

class UpvoteButton extends HTMLElement {
  private initialized = false;
  private isSubmitting = false;

  private get button(): HTMLButtonElement | null {
    return this.querySelector<HTMLButtonElement>("button");
  }

  private get count(): HTMLSpanElement | null {
    return this.querySelector<HTMLSpanElement>(".count");
  }

  private get status(): HTMLSpanElement | null {
    return this.querySelector<HTMLSpanElement>(".status");
  }

  connectedCallback() {
    this.initialize();
    queueMicrotask(() => this.initialize());
  }

  initialize() {
    if (this.initialized) return;
    const button = this.button;
    if (!button) return;

    this.initialized = true;
    button.addEventListener("click", this.handleClick);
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
      const { data, error } = await actions.upvote({ post_id: postId });
      if (error) throw error;

      count.textContent = String(data.upvotes);
      if (status) status.textContent = "Upvote submitted";
    } catch (error) {
      console.error(error);
      if (status) status.textContent = "Upvote failed. Please try again later.";
    } finally {
      this.isSubmitting = false;
      this.setPending(false);
    }
  };
}

if (!customElements.get("upvote-button")) {
  customElements.define("upvote-button", UpvoteButton);
}
