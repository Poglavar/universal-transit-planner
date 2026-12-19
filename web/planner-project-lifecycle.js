// Defines how loaded projects behave in the planner. Reference railways remain
// identifiable as existing infrastructure, but open as editable working copies.
(function initPlannerProjectLifecycle(root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (root) root.__plannerProjectLifecycle = api;
})(typeof window !== 'undefined' ? window : globalThis, function plannerProjectLifecycleFactory() {
    const PROJECT_VERSION = 15;

    // A project stores its physical geometry once, on tracks. Services may
    // cover a whole track or specify a sequence of stations across tracks.
    function isCurrentProject(data) {
        return data?.version === PROJECT_VERSION
            && Array.isArray(data.tracks) && data.tracks.length > 0
            && data.tracks.every(track => track?.gauge && Array.isArray(track.latlngs)
                && track.latlngs.length >= 2 && Array.isArray(track.levels)
                && track.levels.length === track.latlngs.length
                && (track.verticalProfile === undefined
                    || (typeof track.verticalProfile?.inputRevision === 'string'
                        && track.verticalProfile.inputRevision.trim().length > 0)))
            && (data.lines === undefined || (Array.isArray(data.lines)
                && data.lines.every(line => line && !line.latlngs && !line.levels && !line.gauge)));
    }

    function isReferenceProject(project) {
        return project?.purpose === 'existing'
            && project?.access === 'reference';
    }

    function workingCopyPolicy(project) {
        return {
            isReference: isReferenceProject(project),
            canEdit: true,
            saveCreatesNewProject: true,
        };
    }

    function authoredProjectIdentity() {
        return {
            purpose: 'proposal',
            access: 'editable',
            referenceKind: null,
            provenance: null,
        };
    }

    return Object.freeze({
        PROJECT_VERSION,
        isCurrentProject,
        isReferenceProject,
        workingCopyPolicy,
        authoredProjectIdentity,
    });
});
