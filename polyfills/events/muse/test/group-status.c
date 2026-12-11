/* The one ps query Muse uses for hook completion. No setuid or sandbox exception. */
#include <sys/types.h>
#include <sys/sysctl.h>
#include <sys/proc.h>
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

int main(int argc, char **argv) {
    if (argc != 3 || strcmp(argv[1], "-axo") || strcmp(argv[2], "pgid=,stat=")) {
        fputs("Only ps -axo pgid=,stat= is available in this test.\n", stderr);
        return 2;
    }
    int mib[] = {CTL_KERN, KERN_PROC, KERN_PROC_ALL, 0};
    struct kinfo_proc *table = NULL;
    size_t bytes;
    for (;;) {
        if (sysctl(mib, 4, NULL, &bytes, NULL, 0) < 0) { perror("sysctl"); return 1; }
        bytes += 64 * sizeof(*table);
        table = malloc(bytes);
        if (!table) return 1;
        if (sysctl(mib, 4, table, &bytes, NULL, 0) == 0) break;
        int retry = errno == ENOMEM;
        free(table);
        if (!retry) { perror("sysctl"); return 1; }
    }
    for (size_t i = 0; i < bytes / sizeof(*table); i++) {
        char state;
        switch (table[i].kp_proc.p_stat) {
            case SIDL: state = 'I'; break;
            case SRUN: state = 'R'; break;
            case SSLEEP: state = 'S'; break;
            case SSTOP: state = 'T'; break;
            case SZOMB: state = 'Z'; break;
            default: state = '?'; break;
        }
        printf("%d %c\n", table[i].kp_eproc.e_pgid, state);
    }
    free(table);
    return 0;
}
