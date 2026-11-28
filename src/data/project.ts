export type Project = {
    title: string;
    short_desc: string;
    description: string;
    link?: string;
    github?: string;
    tools: string[];
    thumbnail: string;
    image?: string;
    /** Describes the hero image/video for screen readers. */
    alt?: string;
    video?: string;
}