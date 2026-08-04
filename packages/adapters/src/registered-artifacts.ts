import type {
  ArtifactRecord,
  ArtifactRegistry,
  ArtifactStore,
} from "@conductor/contracts";

export class RegisteredArtifactStore implements ArtifactStore {
  readonly #artifacts: ArtifactStore;
  readonly #registry: ArtifactRegistry;

  constructor(artifacts: ArtifactStore, registry: ArtifactRegistry) {
    this.#artifacts = artifacts;
    this.#registry = registry;
  }

  async putJson(
    id: string,
    value: unknown,
    ownerTaskId?: string,
  ): Promise<ArtifactRecord> {
    const artifact = await this.#artifacts.putJson(id, value, ownerTaskId);
    await this.#registry.registerArtifact(artifact, ownerTaskId);
    return artifact;
  }

  async get(id: string): Promise<ArtifactRecord | undefined> {
    return await this.#artifacts.get(id);
  }
}
