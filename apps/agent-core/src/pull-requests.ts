/**
 * PullRequestPort — COD-09/COD-12 : l'agent prépare la PR brouillon, l'humain
 * l'ouvre, et la fusion reste hors périmètre. Le port isole GitHub (règle S06) :
 * l'adaptateur Octokit viendra avec GITHUB_TOKEN ; en attendant, le store
 * mémoire enregistre les brouillons — honnête, documenté, jamais muet.
 */

export interface DraftPullRequest {
  number: number;
  title: string;
  branch: string;
  body: string;
  runId: string;
  url: string;
  createdAt: string;
}

export interface PullRequestPort {
  createDraft(input: { title: string; branch: string; body: string; runId: string }): Promise<DraftPullRequest>;
  list(): DraftPullRequest[];
}

export class InMemoryPullRequestStore implements PullRequestPort {
  private readonly drafts: DraftPullRequest[] = [];
  private counter = 0;

  async createDraft(input: { title: string; branch: string; body: string; runId: string }): Promise<DraftPullRequest> {
    this.counter += 1;
    const draft: DraftPullRequest = {
      number: this.counter,
      title: input.title,
      branch: input.branch,
      body: input.body,
      runId: input.runId,
      url: `local://pull-requests/${this.counter} (Octokit adapter à brancher avec GITHUB_TOKEN)`,
      createdAt: new Date().toISOString(),
    };
    this.drafts.push(draft);
    return { ...draft };
  }

  list(): DraftPullRequest[] {
    return [...this.drafts];
  }
}
