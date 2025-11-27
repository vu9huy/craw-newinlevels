const axios = require('axios');
const cheerio = require('cheerio');
const fs = require('fs').promises;
const { createObjectCsvWriter } = require('csv-writer');

class NewsInLevelsCrawler {
    constructor() {
        this.baseUrl = 'https://www.newsinlevels.com';
        this.headers = {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        };
        this.allNews = [];
    }

    /**
     * Lấy nội dung trang web
     */
    async getPageContent(url) {
        try {
            const response = await axios.get(url, {
                headers: this.headers,
                timeout: 10000
            });
            return response.data;
        } catch (error) {
            console.error(`Lỗi khi lấy ${url}:`, error.message);
            return null;
        }
    }

    /**
     * Delay function
     */
    sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    /**
     * Lấy tất cả link tin tức từ một trang
     */
    async extractNewsLinksFromPage(pageNum) {
        const url = `${this.baseUrl}/page/${pageNum}/`;
        console.log(`Đang crawl trang ${pageNum}...`);

        const html = await this.getPageContent(url);
        if (!html) return [];

        const $ = cheerio.load(html);
        const newsLinks = [];

        $('.news-block').each((index, element) => {
            // Bỏ qua 2 news-block đầu tiên
            if (index < 2) {
                return; // continue trong each loop
            }

            const titleTag = $(element).find('h3 a');
            const link = titleTag.attr('href');
            const title = titleTag.text().trim();

            // Lấy thời gian
            const dateTag = $(element).find('.news-excerpt p').first();
            const date = dateTag.text().trim();

            // Lấy đoạn trích
            const excerptTag = $(element).find('.news-excerpt');
            let excerpt = excerptTag.text().trim();
            excerpt = excerpt.replace(date, '').trim();

            if (link && title) {
                newsLinks.push({
                    title,
                    date,
                    excerpt,
                    baseLink: link
                });
            }
        });

        return newsLinks;
    }

    /**
     * Lấy nội dung chi tiết của một level
     */
    async extractLevelContent(url) {
        const html = await this.getPageContent(url);
        if (!html) return null;

        const $ = cheerio.load(html);

        const content = {
            url,
            text: '',
            videoUrl: '',
            difficultWords: ''
        };

        // Lấy nội dung chính
        const articleContent = $('#nContent');
        if (articleContent.length) {
            const textParts = [];
            
            articleContent.find('p').each((index, element) => {
                const text = $(element).text().trim();
                
                // Bỏ qua các dòng không cần thiết
                if (!text.startsWith('Difficult words:') &&
                    !text.startsWith('Are you a teacher?') &&
                    !text.startsWith('Source:')) {
                    textParts.push(text);
                }

                // Lấy từ vựng khó - lấy tất cả text sau "Difficult words:"
                if (text.startsWith('Difficult words:')) {
                    const difficultWordsText = text.replace('Difficult words:', '').trim();
                    content.difficultWords = difficultWordsText;
                }
            });

            content.text = textParts.join('\n\n');
        }

        // Lấy video URL
        const iframe = $('.video-wrap iframe');
        if (iframe.length) {
            content.videoUrl = iframe.attr('src') || '';
        }

        return content;
    }

    /**
     * Crawl một bài tin tức với cả 3 level
     */
    async crawlNewsArticle(newsInfo) {
        console.log(`  Đang crawl: ${newsInfo.title}`);

        const baseLink = newsInfo.baseLink;
        const baseWithoutLevel = baseLink.includes('-level-')
            ? baseLink.split('-level-')[0]
            : baseLink;

        const newsData = {
            title: newsInfo.title,
            date: newsInfo.date,
            excerpt: newsInfo.excerpt,
            levels: {}
        };

        // Crawl cả 3 level
        for (let level = 1; level <= 3; level++) {
            const levelUrl = `${baseWithoutLevel}-level-${level}/`;
            const levelContent = await this.extractLevelContent(levelUrl);

            if (levelContent) {
                newsData.levels[`level_${level}`] = levelContent;
                await this.sleep(500); // Delay để tránh quá tải server
            }
        }

        return newsData;
    }

    /**
     * Crawl tất cả các trang
     */
    async crawlAllPages(startPage = 1, endPage = 474) {
        console.log(`Bắt đầu crawl từ trang ${startPage} đến ${endPage}...\n`);

        for (let pageNum = startPage; pageNum <= endPage; pageNum++) {
            const newsLinks = await this.extractNewsLinksFromPage(pageNum);

            if (newsLinks.length === 0) {
                console.log(`Không tìm thấy tin tức ở trang ${pageNum}`);
                continue;
            }

            for (const newsInfo of newsLinks) {
                const newsData = await this.crawlNewsArticle(newsInfo);
                this.allNews.push(newsData);
                await this.sleep(1000); // Delay giữa các bài viết
            }

            // Lưu dữ liệu sau mỗi trang để tránh mất dữ liệu
            await this.saveToJson(`news_page_${pageNum}.json`);
            await this.sleep(2000); // Delay giữa các trang
        }

        console.log(`\nĐã crawl xong ${this.allNews.length} tin tức!`);
    }

    /**
     * Lưu dữ liệu vào file JSON
     */
    async saveToJson(filename = 'news_data.json') {
        try {
            await fs.writeFile(
                filename,
                JSON.stringify(this.allNews, null, 2),
                'utf8'
            );
            console.log(`Đã lưu dữ liệu vào ${filename}`);
        } catch (error) {
            console.error(`Lỗi khi lưu JSON:`, error.message);
        }
    }

    /**
     * Lưu dữ liệu vào file CSV
     */
    async saveToCsv(filename = 'news_data.csv') {
        try {
            const csvWriter = createObjectCsvWriter({
                path: filename,
                header: [
                    { id: 'title', title: 'Title' },
                    { id: 'date', title: 'Date' },
                    { id: 'excerpt', title: 'Excerpt' },
                    { id: 'level', title: 'Level' },
                    { id: 'content', title: 'Content' },
                    { id: 'videoUrl', title: 'Video URL' },
                    { id: 'difficultWords', title: 'Difficult Words' }
                ]
            });

            const records = [];
            for (const news of this.allNews) {
                for (const [levelKey, levelData] of Object.entries(news.levels)) {
                    records.push({
                        title: news.title,
                        date: news.date,
                        excerpt: news.excerpt,
                        level: levelKey,
                        content: levelData.text,
                        videoUrl: levelData.videoUrl,
                        difficultWords: levelData.difficultWords
                    });
                }
            }

            await csvWriter.writeRecords(records);
            console.log(`Đã lưu dữ liệu vào ${filename}`);
        } catch (error) {
            console.error(`Lỗi khi lưu CSV:`, error.message);
        }
    }
}

// Sử dụng
async function main() {
    const crawler = new NewsInLevelsCrawler();

    try {
        // Ví dụ 1: Crawl một vài trang để test (trang 1-3)
        await crawler.crawlAllPages(474, 474);

        // Lưu kết quả
        await crawler.saveToJson('news_sample.json');
        await crawler.saveToCsv('news_sample.csv');

        // Ví dụ 2: Crawl tất cả (CẢNH BÁO: sẽ mất rất nhiều thời gian!)
        // await crawler.crawlAllPages(1, 474);
        // await crawler.saveToJson('all_news.json');
        // await crawler.saveToCsv('all_news.csv');

    } catch (error) {
        console.error('Lỗi:', error);
    }
}

// Chạy
main();

module.exports = NewsInLevelsCrawler;